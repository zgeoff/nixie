import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { join } from 'node:path';
import { startWriter } from '../../modules/log/src/writer/start-writer.ts';
import { buildInput, pickStepState, serializeInput } from './build-input.ts';
import { makeFrameReader, writeFrame } from './make-frame-reader.ts';
import { openLogStore, type StepTransaction, type StoredAction, toAction } from './open-log-store.ts';
import type { GuestOptions } from './run-guest.ts';
import { systemPromptText, toolDeclarations } from './tool-declarations.ts';
import type {
  AnswerMessage,
  FrameInput,
  ImageMarker,
  InputBlock,
  InputMessage,
  JSONObject,
  LogRecord,
  LoopGuestFrame,
  LoopHostFrame,
  LoopTurnProfile,
  ModelCallUsage,
  ModelInput,
  StepCall,
} from './types.ts';

// The host: it owns the records, the tools and every decision. One run of this file is one holder
// of the task's lease. It runs task steps until the turn ends: each step sends at most one model
// request to a new guest process, stores the answer, runs that answer's tool calls and commits.
// After any death, of a guest or of this process, the next step reads the records and goes on.
export interface HostOptions {
  readonly folder: string;
  readonly effectURL: string;
  readonly clientFile: string;
  readonly profile: LoopTurnProfile;
  readonly payloadFile?: string;
  // text appended to the system prompt, so a live prompt is long enough to cache
  readonly systemSuffix?: string;
  // a system prompt in place of the scenario's
  readonly systemText?: string;
  // an inbox message to add when the log holds none under this key
  readonly user?: { key: string; text: string; images?: string[] };
  readonly kill?: { point: string; target: 'G' | 'H'; times: number };
  readonly retryDelayMs?: number;
  // which earlier actions the queue's duplicate check matches: the turn's steps, or the step alone
  readonly repeatScope?: 'turn' | 'step';
  readonly imageLimit?: { count: number; bytes: number };
}

class StepError extends Error {
  constructor(
    readonly reason: string,
    readonly waitsForUser = false,
  ) {
    super(reason);
  }
}

const options = JSON.parse(process.env.HOST_OPTIONS ?? '{}') as HostOptions;
const maxStepErrors = 3;
const unansweredLimit = 3;
const writer = await startWriter({ dataDir: options.folder });
const log = await openLogStore(writer, Date.now);
const round = { size: 0, intents: 0, effects: 0, results: 0 };
let killsLeft = options.kill?.times ?? 0;
let guest: Bun.Subprocess | null = null;
let guestsStarted = 0;
let resultLock: Promise<unknown> = Promise.resolve();

function tellClient(event: object): void {
  appendFileSync(options.clientFile, `${JSON.stringify(event)}\n`);
}

function countGuestKills(): number {
  return existsSync(options.clientFile)
    ? readFileSync(options.clientFile, 'utf8')
        .split('\n')
        .filter((line) => line.includes('"type":"kill"') && line.includes('"target":"G"')).length
    : 0;
}

// Kills the guest or this process when the row asks for a kill at this point. A kill of this
// process never returns. A kill of the guest returns true.
async function hit(point: string): Promise<boolean> {
  const { kill } = options;

  if (kill === undefined || kill.point !== point || killsLeft === 0) {
    return false;
  }

  killsLeft -= 1;
  tellClient({ type: 'kill', point, target: kill.target });

  if (kill.target === 'H') {
    process.kill(process.pid, 'SIGKILL');
    await Bun.sleep(10_000);
  }

  guest?.kill('SIGKILL');
  await guest?.exited;

  return true;
}

function sha256(text: string | Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(text).digest('hex');
}

function sumUsage(usage: ModelCallUsage | undefined): number {
  return usage === undefined ? 0 : usage.input + usage.cacheRead + usage.cacheWrite;
}

// The estimate for a request whose guest reported no usage: the input tokens of the transcript's
// last answered request, or 1 token for each 4 bytes of its input when it has none.
function estimateInput(records: readonly LogRecord[], inputBytes: number): number {
  const answered = records.findLast((record) => record.kind === 'model.message');

  return sumUsage(answered?.payload.usage as ModelCallUsage | undefined) || Math.round(inputBytes / 4);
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

async function runEffect(tool: string): Promise<string> {
  const response = await fetch(`${options.effectURL}/tool/${tool}`, { method: 'POST' });

  return ((await response.json()) as { text: string }).text;
}

function renderAction(action: StoredAction): string {
  if (action.status === 'unknown') {
    return `Action ${action.id} is unknown: nixie does not know whether it ran.`;
  }

  return `Action ${action.id} is ${action.status}${action.text === null ? '' : `: ${action.text}`}`;
}

// The lookup that queuing a call runs: an earlier action of the task with an equal action hash,
// when it came from one of the named steps or has no known end yet.
async function readRepeat(tx: StepTransaction, actionHash: string, stepKeys: readonly string[]): Promise<StoredAction | null> {
  const rows = await tx.query('SELECT * FROM spike_actions WHERE action_hash = ? ORDER BY id DESC', [actionHash]);

  return (
    rows
      .map((row) => toAction(row))
      .find((action) => stepKeys.includes(action.stepKey) || ['pending', 'running', 'unknown'].includes(action.status)) ??
    null
  );
}

// Stands in for the action runner: it runs a queued action once and stores how it ended.
async function runAction(id: number, tool: string): Promise<StoredAction> {
  await log.write((tx) => tx.query(`UPDATE spike_actions SET status = 'running' WHERE id = ?`, [id]));
  const text = await runEffect(tool);
  const [row] = await log.write((tx) =>
    tx.query(`UPDATE spike_actions SET status = 'done', text = ? WHERE id = ? RETURNING *`, [text, id]),
  );

  return toAction(row as Record<string, unknown>);
}

// An action that was running when its holder died has no known end, and one that never started
// runs now, as the action runner's own restart does.
async function settleActions(): Promise<void> {
  await log.write((tx) => tx.query(`UPDATE spike_actions SET status = 'unknown' WHERE status = 'running'`));

  for (const action of (await log.readActions()).filter((entry) => entry.status === 'pending')) {
    await runAction(action.id, action.tool);
  }
}

async function storeResult(callKey: string, place: number, text: string, isError: boolean): Promise<void> {
  await log.write(async (tx) => {
    const result = await tx.append({ kind: 'tool_result', payload: { callKey, isError }, erasable: { text } });
    const message: InputMessage = { role: 'result', call: place, isError, content: [{ type: 'text', text }] };
    await tx.append({
      kind: 'model.input_added',
      payload: { source: 'tool', callKey, result: result.seq },
      erasable: { messages: [message] },
    });
  });
}

// Runs one call through the tool call steps: its intent, its effect, then its result with the
// input record beside it.
async function runCall(
  message: LogRecord,
  place: number,
  stepKey: string,
  turnStepKeys: readonly string[],
): Promise<void> {
  const call = (message.erasable.message as AnswerMessage).content.filter((block) => block.type === 'call')[place];

  if (call === undefined) {
    return;
  }

  const callKey = `${message.seq}:${place}`;
  const tool = toolDeclarations.find((entry) => entry.name === call.name);
  const actionHash = tool?.route === 'queued' ? sha256(`${call.name}\n${serializeInput(call.input)}`) : undefined;
  await log.write((tx) =>
    tx.append({
      kind: 'tool_called',
      payload: { callKey, tool: tool?.name ?? 'unknown', ...(actionHash === undefined ? {} : { actionHash }) },
      erasable: { id: call.id, name: call.name, input: call.input },
    }),
  );
  round.intents += 1;

  // the point between a queued call's intent and its action
  if (actionHash !== undefined) {
    await hit('Q9a');
  }

  let text: string;

  if (tool === undefined) {
    text = `No tool is named ${call.name}.`;
  } else if (actionHash === undefined) {
    const effect = runEffect(tool.name);
    await gateRunningTools();
    text = await effect;
  } else {
    const queued = await log.write(async (tx) => {
      const earlier = await readRepeat(tx, actionHash, options.repeatScope === 'step' ? [stepKey] : turnStepKeys);

      if (earlier !== null) {
        return { action: earlier, isNew: false };
      }

      const [row] = await tx.query(
        `INSERT INTO spike_actions (action_hash, step_key, tool, status) VALUES (?, ?, ?, 'pending') RETURNING *`,
        [actionHash, stepKey, tool.name],
      );

      return { action: toAction(row as Record<string, unknown>), isNew: true };
    });
    let action = queued.action;

    if (queued.isNew) {
      const running = runAction(action.id, tool.name);
      await gateRunningTools();
      action = await running;
    }

    text = renderAction(action);
  }

  round.effects += 1;

  if (options.kill?.point === 'K7' && round.size === 3) {
    while (round.effects < 3) {
      await Bun.sleep(5);
    }
  }

  const write = resultLock.then(async () => {
    if (round.effects === 3 && round.size === 3) {
      await hit('K7');
    }

    await storeResult(callKey, place, text, tool === undefined);
    round.results += 1;

    // K8 waits until this first result is stored and the other 2 side effects are still running
    if (round.results === 1 && round.size === 3 && options.kill?.point === 'K8') {
      await waitForToolsRunning(2);

      if (await hit('K8')) {
        await fetch(`${options.effectURL}/release`);
      }
    }
  });
  resultLock = write.catch(() => undefined);
  await write;
}

// K6 waits until all 3 intents are stored and all 3 side effects have started and none has returned
async function gateRunningTools(): Promise<void> {
  if (round.intents === 3 && round.size === 3 && options.kill?.point === 'K6') {
    await waitForToolsRunning(3);

    if (await hit('K6')) {
      await fetch(`${options.effectURL}/release`);
    }
  }
}

// Stores the result of a call whose intent exists and whose result does not. It runs no tool: it
// looks the call up in the action queue, and says the outcome is unknown when the queue has none.
async function settleOpenCall(called: LogRecord, place: number, turnStepKeys: readonly string[]): Promise<void> {
  const actionHash = called.payload.actionHash as string | undefined;
  const earlier = actionHash === undefined ? null : await log.write((tx) => readRepeat(tx, actionHash, turnStepKeys));

  if (earlier !== null) {
    await storeResult(called.payload.callKey as string, place, renderAction(earlier), false);
    tellClient({ type: 'call_settled', tool: called.payload.tool, as: `action ${earlier.status}` });

    return;
  }

  await storeResult(
    called.payload.callKey as string,
    place,
    'This call was interrupted, and nixie does not know whether it ran. Check before you call.',
    true,
  );
  tellClient({ type: 'call_settled', tool: called.payload.tool, as: 'unknown' });
}

async function commitStep(stepKey: string, records: readonly LogRecord[], messageSeq: number): Promise<void> {
  const message = records.find((record) => record.seq === messageSeq);
  const cursor = Math.max(
    0,
    ...records
      .filter((record) => record.kind === 'model.input_added' && record.payload.source === 'inbox')
      .flatMap((record) => record.payload.read as number[]),
  );
  await hit('K9');
  await log.write(async (tx) => {
    await tx.append({ kind: 'task.step_committed', key: stepKey, payload: { stepKey, cursor, message: messageSeq } });
    await tx.query('UPDATE spike_lease SET running_step = NULL WHERE id = 1');

    if (message?.payload.calls === 0) {
      await tx.append({ kind: 'model.turn_ended', payload: { outcome: 'answered', cursor, isCountedByRequest: true } });
    }
  });
  await hit('K9b');
}

function collectTurnStepKeys(records: readonly LogRecord[], stepKey: string): string[] {
  const lastTurnEnd = records.findLast((record) => record.kind === 'model.turn_ended')?.seq ?? 0;

  return [
    ...records
      .filter((record) => record.kind === 'task.step_committed' && record.seq > lastTurnEnd)
      .map((record) => record.payload.stepKey as string),
    stepKey,
  ];
}

interface ImageCut {
  readonly from: number;
  readonly markers: ImageMarker[];
  // the images of the newest record alone pass a limit, so no cut makes the request fit
  readonly isOver: boolean;
}

// Picks where images stop when the input's images pass a limit: the oldest record from which the
// images come to half of each limit or less, with the record that holds the newest image whole.
function pickImageCut(transcript: readonly LogRecord[], input: ModelInput, limit: { count: number; bytes: number }): ImageCut | null {
  const sizes = new Map(
    transcript.flatMap((record) => Object.entries(record.attachments).map(([digest, data]) => [digest, data.length] as const)),
  );
  const shown = input.messages
    .flatMap((message): { type: string; sha256?: string }[] => message.content)
    .filter((block) => block.type === 'image');
  const shownBytes = shown.reduce((sum, block) => sum + (sizes.get(block.sha256 ?? '') ?? 0), 0);

  if (shown.length <= limit.count && shownBytes <= limit.bytes) {
    return null;
  }

  const holders = transcript
    .map((record) => ({
      seq: record.seq,
      blocks: ((record.erasable.messages as InputMessage[] | undefined) ?? [])
        .flatMap((message) => message.content)
        .filter((block): block is Extract<InputBlock, { type: 'image' }> => block.type === 'image'),
    }))
    .filter((holder) => holder.blocks.length > 0);
  let from = holders.at(-1)?.seq ?? 0;
  let count = 0;
  let bytes = 0;

  for (const holder of holders.toReversed()) {
    count += holder.blocks.length;
    bytes += holder.blocks.reduce((sum, block) => sum + (sizes.get(block.sha256) ?? 0), 0);

    if (holder.seq !== from && (count > limit.count / 2 || bytes > limit.bytes / 2)) {
      break;
    }

    from = holder.seq;
  }

  const earlier = transcript.findLast((record) => record.payload.source === 'images');
  const kept = (earlier?.erasable.markers as ImageMarker[] | undefined) ?? [];
  // A marker that the model has read keeps its text. A newly left-out image takes the next number.
  const markers = holders
    .filter((holder) => holder.seq < from)
    .flatMap((holder) => holder.blocks.map((_block, image) => ({ record: holder.seq, image })))
    .map(
      ({ record, image }, index): ImageMarker =>
        kept.find((entry) => entry.record === record && entry.image === image) ?? {
          record,
          image,
          text: `<dropped-image id="${randomUUID().slice(0, 8)}" n="${index + 1}"/>`,
        },
    );
  const newest = holders.filter((holder) => holder.seq >= from);
  const newestBytes = newest.flatMap((holder) => holder.blocks).reduce((sum, block) => sum + (sizes.get(block.sha256) ?? 0), 0);
  const newestCount = newest.reduce((sum, holder) => sum + holder.blocks.length, 0);

  return { from, markers, isOver: newestCount > limit.count || newestBytes > limit.bytes };
}

function toFrameInput(transcript: readonly LogRecord[], input: ModelInput): FrameInput {
  const bytes = new Map(transcript.flatMap((record) => Object.entries(record.attachments)));

  return {
    ...input,
    messages: input.messages.map((message) =>
      message.role === 'assistant'
        ? message
        : {
            ...message,
            content: message.content.map((block) =>
              block.type === 'image'
                ? { type: 'image' as const, mediaType: block.mediaType, data: bytes.get(block.sha256) ?? '' }
                : block,
            ),
          },
    ),
  };
}

// Starts a guest process for this step and sends it one request. It resolves with the guest's
// frame, or with null when the guest's channel closes with no answer.
async function sendRequest(frame: LoopHostFrame & { type: 'request' }, beforeSend: () => Promise<void>): Promise<LoopGuestFrame | null> {
  guestsStarted += 1;
  const socketPath = join(options.folder, `guest-${process.pid}-${guestsStarted}.sock`);
  rmSync(socketPath, { force: true });
  let connection: Socket | null = null;
  const connected = Promise.withResolvers<Socket>();
  const answered = Promise.withResolvers<LoopGuestFrame | null>();
  const server = createServer((socket) => {
    connection = socket;
    socket.on('error', () => undefined);
    socket.on('close', () => answered.resolve(null));
    socket.on(
      'data',
      makeFrameReader((value) => {
        const reply = value as LoopGuestFrame;

        if (reply.request === frame.request) {
          answered.resolve(reply);
        } else {
          console.error(`dropped a frame for request ${reply.request} while request ${frame.request} is open`);
        }
      }),
    );
    connected.resolve(socket);
  });
  await new Promise<void>((resolve) => server.listen(socketPath, resolve));
  const willKillAfterStream = options.kill?.point === 'K4' && options.kill.target === 'G' && killsLeft > 0;
  const guestOptions: GuestOptions = {
    socketPath,
    ...(options.payloadFile === undefined ? {} : { payloadFile: options.payloadFile }),
    ...(willKillAfterStream ? { killAfterStreamFile: options.clientFile } : {}),
  };
  const { HOST_OPTIONS: _hostOptions, MODEL_API_KEY: _modelKey, ...environment } = process.env;
  const guestKillsBefore = countGuestKills();
  guest = Bun.spawn(['bun', join(import.meta.dir, 'run-guest.ts')], {
    env: { ...environment, GUEST_OPTIONS: JSON.stringify(guestOptions) },
    stdout: 'inherit',
    stderr: 'inherit',
  });
  tellClient({ type: 'guest', pid: guest.pid, request: frame.request });

  const socket = await connected.promise;
  await beforeSend();

  if (!socket.destroyed) {
    writeFrame(socket, frame);
  }

  const reply = await answered.promise;

  // The allowance goes only when the guest logged its kill, so a request that failed first leaves
  // the kill for the request that answers.
  if (willKillAfterStream && countGuestKills() > guestKillsBefore) {
    killsLeft -= 1;
  }

  server.close();
  void connection;

  return reply;
}

function endGuest(): void {
  guest?.kill('SIGTERM');
  guest = null;
}

async function runStep(stepKey: string): Promise<void> {
  let records = await log.readAll();
  const interruptions = records.filter((record) => record.kind === 'task.step_interrupted' && record.payload.stepKey === stepKey);
  const errors = records.filter((record) => record.kind === 'task.step_errored' && record.payload.stepKey === stepKey);

  if (interruptions.length >= 2 && (interruptions.at(-1)?.seq ?? 0) > (errors.at(-1)?.seq ?? 0)) {
    throw new StepError('interrupted');
  }

  const turnStepKeys = collectTurnStepKeys(records, stepKey);
  const state = pickStepState(records);

  if (state.kind === 'needs_commit') {
    await commitStep(stepKey, records, state.message);

    return;
  }

  if (state.kind === 'open_round') {
    await settleRound(state.message, state.calls, records, stepKey, turnStepKeys);
    await commitStep(stepKey, await log.readAll(), state.message);

    return;
  }

  if (state.openRequest !== null) {
    const open = records.find((record) => record.seq === state.openRequest);
    const estimate = estimateInput(records, open?.payload.inputBytes as number);
    await log.write((tx) =>
      tx.append({
        kind: 'model.request_ended',
        payload: {
          request: state.openRequest,
          outcome: 'interrupted',
          usage: { input: estimate, output: 0, cacheRead: 0, cacheWrite: 0 },
          isEstimated: true,
        },
      }),
    );
    tellClient({ type: 'request_ended', outcome: 'interrupted' });
  }

  if (!records.some((record) => record.kind === 'model.transcript_opened')) {
    const system = (options.systemText ?? systemPromptText) + (options.systemSuffix ?? '');
    const tools = toolDeclarations.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
    await log.write((tx) =>
      tx.append({
        kind: 'model.transcript_opened',
        payload: {
          reason: 'first',
          summary: null,
          cacheKey: randomUUID(),
          systemHash: sha256(system),
          toolsHash: sha256(serializeInput(tools)),
        },
        erasable: { system, tools, messages: [] },
      }),
    );
  }

  records = await log.readAll();
  const lastTurnEnd = records.findLast((record) => record.kind === 'model.turn_ended');
  const named = new Set(
    records.filter((record) => record.payload.source === 'inbox').flatMap((record) => record.payload.read as number[]),
  );
  const unread = records.filter(
    (record) => record.kind === 'inbox.message' && record.seq > ((lastTurnEnd?.payload.cursor as number | undefined) ?? 0) && !named.has(record.seq),
  );

  if (unread.length > 0) {
    await log.write((tx) =>
      tx.append({
        kind: 'model.input_added',
        payload: { source: 'inbox', read: unread.map((record) => record.seq) },
        erasable: {
          messages: unread.map(
            (record): InputMessage => ({
              role: 'user',
              content: [
                { type: 'text', text: record.erasable.text as string },
                ...Object.keys(record.attachments).map(
                  (digest): InputBlock => ({ type: 'image', mediaType: 'image/png', sha256: digest }),
                ),
              ],
            }),
          ),
        },
        attachments: Object.assign({}, ...unread.map((record) => record.attachments)) as Record<string, string>,
      }),
    );
    records = await log.readAll();
  }

  const opening = records.findLast((record) => record.kind === 'model.transcript_opened') as LogRecord;
  let transcript = records.filter((record) => record.seq >= opening.seq);
  let built = buildInput(transcript);

  if (built.status === 'ready' && options.imageLimit !== undefined) {
    const cut = pickImageCut(transcript, built.input, options.imageLimit);

    // The design ends such a request as an overflow, which compacts once. The spike builds no
    // compaction, so the turn waits for the user here, with no request sent.
    if (cut?.isOver === true) {
      throw new StepError('overflow', true);
    }

    if (cut !== null) {
      await log.write((tx) =>
        tx.append({
          kind: 'model.input_added',
          payload: { source: 'images', from: cut.from },
          erasable: { messages: [], markers: cut.markers },
        }),
      );
      records = await log.readAll();
      transcript = records.filter((record) => record.seq >= opening.seq);
      built = buildInput(transcript);
    }
  }

  if (built.status !== 'ready') {
    throw new Error(`the input is not ready: ${built.status}`);
  }

  const lastUnansweredError = records.findLast(
    (record) => record.kind === 'task.step_errored' && record.payload.reason === 'requests_unanswered',
  );
  const floor = Math.max(lastTurnEnd?.seq ?? 0, lastUnansweredError?.seq ?? 0);
  const ends = records
    .filter((record) => record.seq > floor && (record.kind === 'model.message' || record.kind === 'model.request_ended'))
    .slice(-unansweredLimit);
  const isUnanswered = (record: LogRecord) =>
    record.kind === 'model.request_ended' &&
    (record.payload.outcome === 'interrupted' || (record.payload.outcome === 'failed' && record.payload.error === 'guest'));

  if (ends.length === unansweredLimit && ends.every((record) => isUnanswered(record))) {
    throw new StepError('requests_unanswered', true);
  }

  const bytes = serializeInput(built.input);
  const started = await log.write((tx) =>
    tx.append({
      kind: 'model.request_started',
      payload: { purpose: 'turn', stepKey, inputHash: sha256(bytes), inputBytes: Buffer.byteLength(bytes) },
    }),
  );
  const reply = await sendRequest(
    { type: 'request', request: started.seq, profile: options.profile, input: toFrameInput(transcript, built.input) },
    async () => {
      await hit('K1');
    },
  );

  if (reply === null || reply.type === 'failed') {
    const error = reply === null ? 'guest' : reply.error;
    const usage = reply?.usage ?? {
      input: estimateInput(records, Buffer.byteLength(bytes)),
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
    };
    await log.write((tx) =>
      tx.append({
        kind: 'model.request_ended',
        payload: { request: started.seq, outcome: 'failed', error, usage, ...(reply?.usage === undefined ? { isEstimated: true } : {}) },
        erasable: { detail: reply?.detail ?? 'the guest closed its channel with no answer' },
      }),
    );
    tellClient({ type: 'request_ended', outcome: 'failed', error });
    endGuest();

    throw new StepError(error);
  }

  await hit('K4');
  const calls = reply.message.content.filter((block) => block.type === 'call');
  const text = reply.message.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
  const message = await log.write(async (tx) => {
    const stored = await tx.append({
      kind: 'model.message',
      payload: { request: started.seq, stop: reply.stop, calls: calls.length, usage: reply.usage },
      erasable: { message: reply.message },
    });

    if (text !== '') {
      await tx.append({ kind: 'model.reply', payload: { message: stored.seq, isKept: true }, erasable: { text } });
    }

    return stored;
  });

  if (text !== '') {
    tellClient({ type: 'message', text, message: message.seq });
  }

  await hit('K5');
  round.size = calls.length;
  round.intents = 0;
  round.effects = 0;
  round.results = 0;
  await Promise.all(calls.map((_call, place) => runCall(message, place, stepKey, turnStepKeys)));
  await resultLock;
  await commitStep(stepKey, await log.readAll(), message.seq);
  endGuest();
}

async function settleRound(
  messageSeq: number,
  calls: readonly StepCall[],
  records: readonly LogRecord[],
  stepKey: string,
  turnStepKeys: readonly string[],
): Promise<void> {
  const message = records.find((record) => record.seq === messageSeq) as LogRecord;
  round.size = 0;

  for (const [place, call] of calls.entries()) {
    if (call.result !== null) {
      continue;
    }

    if (call.intent === null) {
      await runCall(message, place, stepKey, turnStepKeys);
    } else {
      await settleOpenCall(records.find((record) => record.seq === call.intent) as LogRecord, place, turnStepKeys);
    }
  }
}

// One holder's life: it takes the lease, marks the step that the last holder left running as
// interrupted, as the restart sweep does, and runs steps until the turn ends or the task stops.
async function runTask(): Promise<string> {
  const { runningStep } = await log.claim();

  if (options.user !== undefined) {
    const user = options.user;
    const held = (await log.readAll()).some((record) => record.kind === 'inbox.message' && record.key === user.key);

    if (!held) {
      await log.write((tx) =>
        tx.append({
          kind: 'inbox.message',
          key: user.key,
          erasable: { text: user.text },
          attachments: Object.fromEntries((user.images ?? []).map((data) => [sha256(Buffer.from(data, 'base64')), data])),
        }),
      );
    }
  }

  if (runningStep !== null) {
    await log.write((tx) => tx.append({ kind: 'task.step_interrupted', payload: { stepKey: runningStep } }));
  }

  await settleActions();

  for (;;) {
    const records = await log.readAll();
    const stopped = records.findLast((record) => record.kind === 'task.failed' || record.kind === 'task.held');

    if (stopped !== undefined) {
      return `${stopped.kind === 'task.failed' ? 'failed' : 'held'} ${stopped.payload.reason as string}`;
    }

    const lastTurnEnd = records.findLast((record) => record.kind === 'model.turn_ended');
    const cursor = (lastTurnEnd?.payload.cursor as number | undefined) ?? 0;
    const lastCommit = records.findLast((record) => record.kind === 'task.step_committed')?.seq ?? 0;
    const hasOpenWork = records.some(
      (record) => record.seq > Math.max(lastCommit, lastTurnEnd?.seq ?? 0) && record.kind.startsWith('model.request'),
    );

    if (!records.some((record) => record.kind === 'inbox.message' && record.seq > cursor) && !hasOpenWork) {
      return 'done';
    }

    const stepKey = `step-${records.filter((record) => record.kind === 'task.step_committed').length + 1}`;
    const lastError = records.findLast((record) => record.kind === 'task.step_errored' && record.payload.stepKey === stepKey);
    const retryAtMs = (lastError?.payload.retryAtMs as number | undefined) ?? 0;

    if (Date.now() < retryAtMs) {
      tellClient({ type: 'retry_wait', leftMs: retryAtMs - Date.now() });
      // the retry delay is the state K10 names: a step error whose retry time is still ahead
      await hit('K10');
      await Bun.sleep(Math.max(0, retryAtMs - Date.now()));
    }

    await log.write((tx) => tx.query('UPDATE spike_lease SET running_step = ? WHERE id = 1', [stepKey]));

    try {
      await runStep(stepKey);
    } catch (error) {
      if (!(error instanceof StepError)) {
        throw error;
      }

      const reason = error.reason;
      const waits = error.waitsForUser;
      await log.write(async (tx) => {
        const count = (await tx.query(`SELECT COUNT(*) AS n FROM spike_log WHERE kind = 'task.step_errored' AND key IS NULL AND json_extract(payload, '$.stepKey') = ?`, [stepKey]))[0]?.n as number;
        const payload: JSONObject = { stepKey, reason, retryAtMs: Date.now() + (options.retryDelayMs ?? 200) };
        await tx.append({ kind: 'task.step_errored', payload });
        await tx.query('UPDATE spike_lease SET running_step = NULL WHERE id = 1');

        if (waits) {
          await tx.append({ kind: 'task.held', payload: { reason } });
        } else if (count + 1 >= maxStepErrors) {
          await tx.append({ kind: 'task.failed', payload: { reason: `step_errors:${reason}` } });
        }
      });
      tellClient({ type: 'step_error', reason });
    }
  }
}

const outcome = await runTask();
tellClient({ type: 'turn_end', outcome });
console.log(JSON.stringify({ outcome, ...log.counts }));
process.exit(0);
