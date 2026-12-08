import { appendFileSync, rmSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { join } from 'node:path';
import { isContextOverflow } from '@earendil-works/pi-ai';
import { startWriter } from '../../modules/log/src/writer/start-writer.ts';
import {
  buildCallKey,
  buildInput,
  type CallState,
  collectCalls,
  type InputMessage,
  pickTurnState,
  renderBlock,
} from './build-input.ts';
import { type LogRecord, openLogStore } from './log-store.ts';
import { makeFrameReader, writeFrame } from './make-frame-reader.ts';
import type { GuestOptions } from './run-guest.ts';
import { systemPromptText, toolDeclarations } from './tool-declarations.ts';

// The host: it owns the transcript, the tools and every decision. It builds each model input from
// records, starts a guest to run the model loop, stores the assistant's call list, each tool's
// intent and each outcome as they happen, and commits the step. After any death, of the guest or of
// this process, it reads the records, settles what was open and goes on.
export interface HostOptions {
  readonly folder: string;
  readonly effectURL: string;
  readonly guest: Omit<GuestOptions, 'socketPath'>;
  readonly clientFile: string;
  // text appended to the system prompt, so a live prompt is long enough to cache
  readonly systemSuffix?: string;
  // a user message to add when the log holds none under this key
  readonly user?: { key: string; text: string };
  readonly kill?: { point: string; target: 'G' | 'H'; times: number; step?: number };
  readonly retryDelayMs?: number;
  readonly maxRetries?: number;
  readonly restartLimit?: number;
  // a message that arrives while the first answer streams
  readonly inject?: { kind: 'steer' | 'interrupt'; text: string };
}

const options = JSON.parse(process.env.HOST_OPTIONS ?? '{}') as HostOptions;
const blockKey = 'spike-block-key-kept-on-the-host';
const writer = await startWriter({ dataDir: options.folder });
const log = await openLogStore(writer, Date.now);
const inFlightTools = new Set<Promise<unknown>>();
let killsLeft = options.kill?.times ?? 0;
let guest: Bun.Subprocess | null = null;
let guestSocket: Socket | null = null;
let hasInjected = false;
let guestsStarted = 0;
const round = { assistantSeq: 0, size: 0, intents: 0, effects: 0, outcomes: 0 };
let deltasSeen = 0;
let outcomeLock: Promise<unknown> = Promise.resolve();

function tellClient(event: object): void {
  appendFileSync(options.clientFile, `${JSON.stringify(event)}\n`);
}

// Kills the guest or this process when the row asks for a kill at this point. A kill of this
// process never returns. A kill of the guest returns true, and the caller sends no answer.
async function hit(point: string, step?: number): Promise<boolean> {
  const { kill } = options;

  if (kill === undefined || kill.point !== point || killsLeft === 0) {
    return false;
  }

  if (kill.step !== undefined && step !== undefined && kill.step !== step) {
    return false;
  }

  killsLeft -= 1;
  tellClient({ type: 'kill', point, target: kill.target });

  if (kill.target === 'H') {
    guest?.kill('SIGKILL');
    process.kill(process.pid, 'SIGKILL');
    await Bun.sleep(10_000);
  }

  guest?.kill('SIGKILL');
  await guest?.exited;

  return true;
}

async function seedLog(): Promise<void> {
  await log.append('system', 'system', {
    role: 'system',
    content: systemPromptText + (options.systemSuffix ?? ''),
    toolsAdded: toolDeclarations.map(({ name, description, parameters }) => ({ name, description, parameters })),
  });

  if (options.user !== undefined) {
    await log.append('user', options.user.key, { text: options.user.text });
  }
}

async function runTool(state: Pick<CallState, 'key' | 'call'>): Promise<{ text: string; isError: boolean }> {
  const held = (await log.readAll()).find((record) => record.kind === 'tool_outcome' && record.key === state.key);

  if (held !== undefined) {
    return held.body as { text: string; isError: boolean };
  }

  await log.append('tool_intent', state.key, { name: state.call.name, arguments: state.call.arguments });
  round.intents += 1;
  const effect = fetch(`${options.effectURL}/tool/${state.call.name}`, { method: 'POST' });

  // K6 waits until all 3 side effects have started and none has returned, then kills
  if (round.intents === 3 && options.kill?.point === 'K6') {
    await waitForToolsRunning(3);

    if (await hit('K6')) {
      await fetch(`${options.effectURL}/release`);
    }
  }

  const { text } = (await (await effect).json()) as { text: string };
  round.effects += 1;
  const isGated = options.kill?.point === 'K7';

  if (isGated && round.size === 3) {
    while (round.effects < 3) {
      await Bun.sleep(5);
    }
  }

  const write = outcomeLock.then(async () => {
    if (round.effects === 3 && round.size === 3) {
      await hit('K7');
    }

    await log.append('tool_outcome', state.key, { text, isError: false });
    round.outcomes += 1;
    tellClient({ type: 'tool', name: state.call.name });

    // K8 waits until this first outcome is stored and the other 2 side effects are still running
    if (round.outcomes === 1 && round.size === 3 && options.kill?.point === 'K8') {
      await waitForToolsRunning(2);

      if (await hit('K8')) {
        await fetch(`${options.effectURL}/release`);
      }
    }
  });
  outcomeLock = write.catch(() => undefined);
  await write;

  return { text, isError: false };
}

async function waitForToolsRunning(count: number): Promise<void> {
  for (;;) {
    const state = (await (await fetch(`${options.effectURL}/tool-state`)).json()) as { running: number };

    if (state.running === count) {
      return;
    }

    await Bun.sleep(5);
  }
}

// Gives every call of an open round an outcome before any model sees the round. A call with no
// stored intent never started, so it runs. A call with an intent and no outcome runs again only
// when its tool is safe to repeat; otherwise the model is told the call was interrupted.
async function settleRound(calls: readonly CallState[]): Promise<void> {
  for (const state of calls) {
    if (state.outcome !== null) {
      continue;
    }

    if (state.hasIntent && state.replay === 'never') {
      await log.append('tool_outcome', state.key, {
        text: 'This call was interrupted and nobody knows whether it finished. It was not run again.',
        isError: true,
        isInterrupted: true,
      });
      tellClient({ type: 'tool_interrupted', name: state.call.name });
    } else {
      await runTool(state);
    }
  }
}

async function commitStep(assistantSeq: number, isFinal: boolean): Promise<void> {
  const records = await log.readAll();
  const step = records.filter((record) => record.kind === 'step_commit').length + 1;
  await hit('B1', step);
  await log.append('step_commit', `assistant:${assistantSeq}`, {
    step,
    assistantSeq,
    cursor: records.at(-1)?.seq ?? 0,
    isFinal,
  });
}

async function deliverPending(): Promise<InputMessage[]> {
  const records = await log.readAll();
  const delivered: InputMessage[] = [];

  for (const pending of records.filter((record) => record.kind === 'user_pending')) {
    const key = `pending:${pending.seq}`;

    if (!records.some((record) => record.kind === 'user' && record.key === key)) {
      const record = await log.append('user', key, pending.body);
      delivered.push({
        role: 'user',
        content: [{ type: 'text', text: (pending.body as { text: string }).text }],
        timestamp: record.atMs,
      });
    }
  }

  return delivered;
}

type Purpose = { kind: 'step' } | { kind: 'summary'; failedSeq: number; cutSeq: number };

async function runGuest(messages: InputMessage[], purpose: Purpose): Promise<void> {
  guestsStarted += 1;
  const socketPath = join(options.folder, `guest-${process.pid}-${guestsStarted}.sock`);
  rmSync(socketPath, { force: true });
  let isKilled = false;
  let step = 0;
  deltasSeen = 0;

  async function answerFrame(frame: Record<string, unknown>): Promise<unknown> {
    const type = frame.type as string;

    if (type === 'hello') {
      return { messages };
    }

    if (type === 'request_starting') {
      const records = await log.readAll();
      step = records.filter((record) => record.kind === 'step_commit').length + 1;
      await log.append('request_started', null, { step, purpose: purpose.kind });
      isKilled = await hit('K1');

      return {};
    }

    if (type === 'assistant') {
      const message = frame.message as InputMessage & {
        stopReason: string;
        errorMessage?: string;
        content: { type: string; text?: string }[];
      };
      isKilled = await hit('K4');

      if (isKilled) {
        return {};
      }

      if (message.stopReason === 'aborted') {
        await log.append('request_aborted', null, { usage: message.usage });
        tellClient({ type: 'answer_reset', reason: 'aborted' });
      } else if (message.stopReason === 'error') {
        const isOverflow = isContextOverflow(message as never);
        await log.append('request_failed', null, {
          error: message.errorMessage,
          isOverflow,
          retryAtMs: Date.now() + (isOverflow ? 0 : (options.retryDelayMs ?? 1000)),
        });
        tellClient({ type: 'answer_reset', reason: 'error' });
      } else if (purpose.kind === 'summary') {
        await log.append('compaction', `after:${purpose.failedSeq}`, {
          cutSeq: purpose.cutSeq,
          summary: message.content.map((block) => block.text ?? '').join(''),
          usage: message.usage,
        });
      } else {
        const record = await log.append('assistant', null, message);
        round.assistantSeq = record.seq;
        round.size = collectCalls(record).length;
        round.intents = 0;
        round.effects = 0;
        round.outcomes = 0;
        tellClient({ type: 'message', text: message.content.map((block) => block.text ?? '').join('') });
        isKilled = await hit('K5');
      }

      return {};
    }

    if (type === 'message') {
      const message = frame.message as InputMessage;

      if (message.role === 'system' && purpose.kind === 'step') {
        await log.append('system', null, message);
      }

      return {};
    }

    if (type === 'tool_call') {
      const records = await log.readAll();
      const assistant = records.findLast((record) => record.kind === 'assistant') as LogRecord;
      const calls = collectCalls(assistant);
      const index = calls.findIndex((call) => call.id === frame.toolCallID);
      const call = calls[index] as (typeof calls)[number];

      return runTool({ key: buildCallKey(assistant.seq, index), call });
    }

    if (type === 'steering') {
      return { messages: purpose.kind === 'summary' ? [] : await deliverPending() };
    }

    if (type === 'turn_end') {
      if (purpose.kind === 'summary') {
        return { isFinal: true };
      }

      const state = pickTurnState(await log.readAll());

      if (state.kind !== 'needs_step_commit') {
        return { isFinal: true };
      }

      await commitStep(state.assistantSeq, state.isFinal);
      isKilled = await hit('K9', step);

      return { isFinal: state.isFinal };
    }

    return {};
  }

  const server = createServer((socket) => {
    guestSocket = socket;
    let tail: Promise<unknown> = Promise.resolve();
    socket.on('error', () => undefined);
    socket.on(
      'data',
      makeFrameReader((value) => {
        const frame = value as Record<string, unknown>;

        if (frame.type === 'payload') {
          tellClient({ type: 'payload', payload: frame.payload });

          return;
        }

        if (frame.type === 'delta') {
          tellClient({ type: 'delta', text: frame.text });
          tail = tail.then(async () => {
            deltasSeen += 1;
            isKilled = isKilled || (deltasSeen >= 3 && (await hit('K2')));

            if (options.inject !== undefined && !hasInjected) {
              hasInjected = true;
              await log.append('user_pending', null, { text: options.inject.text });

              if (options.inject.kind === 'interrupt') {
                writeFrame(socket, { type: 'abort' });
              }
            }
          });

          return;
        }

        const work = (frame.type === 'tool_call' ? Promise.resolve() : tail).then(async () => {
          const value = await answerFrame(frame);

          if (!isKilled && !socket.destroyed) {
            writeFrame(socket, { id: frame.id, value });
          }
        });

        if (frame.type === 'tool_call') {
          inFlightTools.add(work);
          void work.finally(() => inFlightTools.delete(work));
        } else {
          tail = work.catch((error: unknown) => console.error('host frame failed', error));
        }
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(socketPath, resolve));

  const guestOptions: GuestOptions = { ...options.guest, socketPath };
  guest = Bun.spawn(['bun', join(import.meta.dir, options.guest.loop === 'own' ? 'run-guest-own-loop.ts' : 'run-guest.ts')], {
    env: {
      ...process.env,
      GUEST_OPTIONS: JSON.stringify({
        ...guestOptions,
        withoutTools: purpose.kind === 'summary',
        killAfterStream:
          options.kill?.point === 'K4' && options.kill.target === 'G' && killsLeft > 0 && purpose.kind === 'step',
      }),
    },
    stdout: 'inherit',
    stderr: 'inherit',
  });

  if (options.kill?.point === 'K4' && options.kill.target === 'G' && killsLeft > 0) {
    killsLeft -= 1;
    tellClient({ type: 'kill', point: 'K4', target: 'G' });
  }

  await guest.exited;
  await Promise.allSettled([...inFlightTools]);
  await outcomeLock;
  guestSocket?.destroy();
  guestSocket = null;
  server.close();
  guest = null;
}

function renderTranscript(records: readonly LogRecord[], cutSeq: number): string {
  return records
    .filter((record) => record.seq <= cutSeq && ['user', 'assistant', 'tool_outcome'].includes(record.kind))
    .map((record) => renderBlock(blockKey, record.seq, `${record.kind}: ${JSON.stringify(record.body)}`))
    .join('\n');
}

async function runTurn(): Promise<string> {
  for (;;) {
    const records = await log.readAll();
    const state = pickTurnState(records);

    if (state.kind === 'done') {
      return 'done';
    }

    if (state.kind === 'failed') {
      return `failed ${state.reason}`;
    }

    if (state.kind === 'needs_step_commit') {
      await commitStep(state.assistantSeq, state.isFinal);
      continue;
    }

    if (state.kind === 'open_round') {
      round.assistantSeq = state.assistantSeq;
      round.size = state.calls.length;
      round.intents = state.calls.filter((call) => call.hasIntent).length;
      round.effects = round.intents;
      round.outcomes = state.calls.filter((call) => call.outcome !== null).length;
      await settleRound(state.calls);
      continue;
    }

    if (state.openRequestSeq !== null) {
      await log.append('request_interrupted', `request:${state.openRequestSeq}`, {});
      tellClient({ type: 'answer_reset', reason: 'interrupted' });
      continue;
    }

    if (state.interruptionsInARow >= (options.restartLimit ?? 5)) {
      await log.append('turn_failed', null, { reason: 'restart_limit' });
      continue;
    }

    const lastFailed = records.findLast((record) => record.kind === 'request_failed');
    const lastCommitSeq = records.findLast((record) => record.kind === 'step_commit')?.seq ?? 0;

    if (lastFailed !== undefined && lastFailed.seq > lastCommitSeq) {
      const failed = lastFailed.body as { isOverflow: boolean };
      const compactions = records.filter((record) => record.kind === 'compaction');

      if (failed.isOverflow && !compactions.some((record) => record.key === `after:${lastFailed.seq}`)) {
        if (compactions.some((record) => record.seq > lastCommitSeq)) {
          await log.append('turn_failed', null, { reason: 'overflow_after_compaction' });
          continue;
        }

        await runGuest(
          [
            { role: 'system', content: 'Summarise the conversation in 2 sentences.' },
            {
              role: 'user',
              content: [{ type: 'text', text: renderTranscript(records, lastCommitSeq) }],
              timestamp: lastFailed.atMs,
            },
          ],
          { kind: 'summary', failedSeq: lastFailed.seq, cutSeq: lastCommitSeq },
        );
        continue;
      }

      if (!failed.isOverflow && state.failedAttempts > (options.maxRetries ?? 3)) {
        await log.append('turn_failed', null, { reason: 'retries_exhausted' });
        continue;
      }
    }

    if (state.retryAtMs !== null && Date.now() < state.retryAtMs) {
      tellClient({ type: 'retry_wait', untilMs: state.retryAtMs, leftMs: state.retryAtMs - Date.now() });
      // the retry delay is the state K10 names: a failed request whose retry time is still ahead
      await hit('K10');
      await Bun.sleep(Math.max(0, state.retryAtMs - Date.now()));
    }

    await deliverPending();
    await runGuest(buildInput(await log.readAll()), { kind: 'step' });
  }
}

await seedLog();
const outcome = await runTurn();
tellClient({ type: 'turn_end', outcome });
console.log(JSON.stringify({ outcome, ...log.counts }));
process.exit(0);
