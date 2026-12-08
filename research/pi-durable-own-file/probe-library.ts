import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import {
  CompactionTask,
  createRegistry,
  defineExtension,
  defineTool,
  Harness,
  hook,
  MemoryStorage,
  type Storage,
} from '@earendil-works/pi-durable';
import { SqliteStorage } from '@earendil-works/pi-durable/storage/sqlite';
import { obj, str } from '@earendil-works/pi-schema';
import { openBunSqliteDatabase } from './open-bun-sqlite-database.ts';

// The measurements of this design that need the library alone, in one process, with the library's
// scripted provider: 2 owners of one file, a crash beside a stream, a message that interrupts a
// model call, and who compacts. Pass the probe's name.
const context = BACKGROUND_CONTEXT;
const runsFolder = join(import.meta.dir, 'runs');

interface StoredEntry {
  readonly id: number;
  readonly kind: string;
  readonly model?: readonly { readonly stopReason?: string; readonly isError?: boolean; readonly content?: unknown }[];
}

async function readEntries(storage: Storage, conversationID: unknown): Promise<StoredEntry[]> {
  const page = await storage.scanEntries({ conversationId: conversationID, order: 'ascending' } as never, 400, undefined, context);

  return page.items as unknown as StoredEntry[];
}

function summarize(entries: readonly StoredEntry[]): string {
  return entries
    .map((entry) => {
      const [message] = entry.model ?? [];
      const kind = entry.kind.replace('pi.', '');

      if (message?.stopReason !== undefined) {
        return `${kind}(${message.stopReason})`;
      }

      return message?.isError === true ? `${kind}(error)` : kind;
    })
    .join(' ');
}

// Opens 2 harnesses on one SQLite file, each through its own connection, while the first has a tool
// running, and records what each one does.
async function probeTwoOwners(): Promise<unknown> {
  const folder = await mkdtemp(join(tmpdir(), 'pi-own-file-owners-'));
  const path = join(folder, 'pi.db');
  const runs: string[] = [];
  const reports: string[] = [];
  let modelCalls = 0;

  async function openOwner(name: string) {
    const faux = fauxProvider();
    const models = createModels();
    models.setProvider(faux.provider);
    faux.setResponses(
      Array.from({ length: 10 }, () => (transcript: { messages: readonly { role: string }[] }) => {
        modelCalls += 1;

        return transcript.messages.some((message) => message.role === 'toolResult')
          ? fauxAssistantMessage([fauxText(`answered by ${name}`)])
          : fauxAssistantMessage([fauxToolCall('slow', { why: 'probe' })], { stopReason: 'toolUse' });
      }),
    );
    const registry = createRegistry();
    registry.install(
      defineExtension({
        name: 'slow',
        tools: [
          defineTool({
            name: 'slow',
            description: 'Takes 2 seconds',
            parameters: obj({ why: str() }),
            replay: 'safe',
            execute: async () => {
              runs.push(name);
              await Bun.sleep(2000);

              return { output: [{ type: 'text', text: `slow ran in ${name}` }] };
            },
          }),
        ],
      }),
    );
    const storage = await SqliteStorage.open(openBunSqliteDatabase(path));
    const harness = await Harness.open(
      storage,
      {
        models,
        registry,
        onReport: (report) => {
          const cause = 'error' in report && report.error instanceof Error ? `: ${report.error.message}` : '';
          reports.push(`${name}: ${report.kind}${cause}`);
        },
      },
      context,
    );
    const model = faux.getModel();
    const root = await harness.root(context, { agent: { model: { provider: model.provider, modelId: model.id } } });
    harness.resume();

    return { storage, harness, root };
  }

  const first = await openOwner('first');
  const firstSubmission = await first.root.submit({ type: 'input', content: 'go', requestId: 'turn-1' }, context);
  const firstSettled = firstSubmission.wait(context).then(
    (settled) => settled.status,
    (error: unknown) => `rejected: ${error instanceof Error ? error.message : String(error)}`,
  );
  await Bun.sleep(500);
  const second = await openOwner('second');
  const secondSubmission = await second.root.submit({ type: 'input', content: 'go', requestId: 'turn-1' }, context);
  const secondSettled = secondSubmission.wait(context).then(
    (settled) => settled.status,
    (error: unknown) => `rejected: ${error instanceof Error ? error.message : String(error)}`,
  );
  const outcomes = await Promise.race([
    Promise.all([firstSettled, secondSettled]),
    Bun.sleep(20_000).then(() => ['no answer in 20 s', 'no answer in 20 s']),
  ]);
  const result = {
    firstOwner: outcomes[0],
    secondOwner: outcomes[1],
    toolRunsByOwner: runs,
    modelCalls,
    reports,
    entries: summarize(await readEntries(second.storage, second.root.id)),
  };
  await rm(folder, { recursive: true, force: true });

  return result;
}

// Runs one conversation that streams a long answer beside another whose tool kills the process, in
// a child process that is started again after each crash, until the first conversation settles.
async function probeCrashBesideStream(): Promise<unknown> {
  const folder = await mkdtemp(join(tmpdir(), 'pi-own-file-crash-'));
  const starts: string[] = [];
  let outcome = 'never';

  while (outcome === 'never' && starts.length < 60) {
    const child = Bun.spawn(['bun', import.meta.path, 'crash-child', folder], { stdout: 'pipe', stderr: 'pipe' });
    const output = await new Response(child.stdout).text();
    await child.exited;
    const line = output.trim().split('\n').findLast((text) => text.startsWith('{'));
    starts.push(`exit ${child.exitCode}`);

    if (line !== undefined) {
      outcome = line;
    }
  }

  const count = (name: string) => (existsSync(join(folder, name)) ? readFileSync(join(folder, name), 'utf8').trim().split('\n').length : 0);
  const result = {
    childStarts: starts,
    crashes: count('crashes'),
    streamRequests: count('stream-requests'),
    streamConversation: outcome,
  };
  await rm(folder, { recursive: true, force: true });

  return result;
}

async function runCrashChild(folder: string): Promise<void> {
  const faux = fauxProvider({ tokensPerSecond: 40 });
  const models = createModels();
  models.setProvider(faux.provider);
  faux.setResponses(
    Array.from({ length: 40 }, () => (transcript: { messages: readonly { role: string; content: unknown }[] }) => {
      const first = JSON.stringify(transcript.messages.find((message) => message.role === 'user')?.content ?? '');

      if (first.includes('stream')) {
        appendFileSync(join(folder, 'stream-requests'), 'x\n');

        // about 5 seconds of stream, which a crash 1 second in always cuts
        return fauxAssistantMessage([fauxText('word '.repeat(200))]);
      }

      return fauxAssistantMessage([fauxToolCall('die', { why: 'probe' })], { stopReason: 'toolUse' });
    }),
  );
  const registry = createRegistry();
  registry.install(
    defineExtension({
      name: 'die',
      tools: [
        defineTool({
          name: 'die',
          description: 'Kills the process',
          parameters: obj({ why: str() }),
          execute: async () => {
            await Bun.sleep(1000);
            appendFileSync(join(folder, 'crashes'), 'x\n');
            process.kill(process.pid, 'SIGKILL');

            return { output: [{ type: 'text', text: 'unreachable' }] };
          },
        }),
      ],
    }),
  );
  const storage = await SqliteStorage.open(openBunSqliteDatabase(join(folder, 'pi.db')));
  const harness = await Harness.open(storage, { models, registry }, context);
  const model = faux.getModel();
  const agent = { model: { provider: model.provider, modelId: model.id } };
  const root = await harness.root(context, { agent });
  const idPath = join(folder, 'other-conversation');
  const other = existsSync(idPath)
    ? await harness.conversation(Number(readFileSync(idPath, 'utf8')) as never, context)
    : await harness.createConversation({ ownership: { kind: 'ownerless' }, agent }, context);

  if (other === undefined) {
    throw new Error('the second conversation is gone');
  }

  writeFileSync(idPath, String(other.id));
  harness.resume();
  const stream = await root.submit({ type: 'input', content: 'stream a long answer', requestId: 'stream-1' }, context);
  // each start gives the other conversation a new input, so its tool kills the process every time
  await other.submit({ type: 'input', content: 'call the tool', whenBusy: 'followUp' }, context);
  const settled = await stream.wait(context);
  console.log(
    JSON.stringify({
      status: settled.status,
      reason: 'reason' in settled ? settled.reason : undefined,
      entries: summarize(await readEntries(storage, root.id)),
    }),
  );
  process.exit(0);
}

// Sends a message from the user while the model's answer streams, in the 2 ways the library has:
// a steering input, and an abort followed by a new input.
async function probeInterrupt(): Promise<unknown> {
  const results: Record<string, unknown> = {};

  for (const way of ['steer', 'abort then input'] as const) {
    const faux = fauxProvider({ tokensPerSecond: 40 });
    const models = createModels();
    models.setProvider(faux.provider);
    const storage = new MemoryStorage();
    const harness = await Harness.open(storage, { models, registry: createRegistry() }, context);
    const model = faux.getModel();
    const root = await harness.root(context, { agent: { model: { provider: model.provider, modelId: model.id } } });
    const requestStartsMs: number[] = [];
    const secondRequestSaw: string[] = [];
    const startedAtMs = Date.now();
    faux.setResponses([
      () => {
        requestStartsMs.push(Date.now() - startedAtMs);

        // about 5 seconds of stream
        return fauxAssistantMessage([fauxText('word '.repeat(200))]);
      },
      (transcript: { messages: readonly { role: string; content: unknown }[] }) => {
        requestStartsMs.push(Date.now() - startedAtMs);
        secondRequestSaw.push(
          ...transcript.messages.map((message) => `${message.role}:${JSON.stringify(message.content).slice(0, 40)}`),
        );

        return fauxAssistantMessage([fauxText('the second answer')]);
      },
    ]);

    const first = await root.submit({ type: 'input', content: 'talk for a while' }, context);
    await Bun.sleep(1000);
    const sentAtMs = Date.now() - startedAtMs;
    let second: Awaited<ReturnType<typeof root.submit>>;

    if (way === 'steer') {
      second = await root.submit({ type: 'input', content: 'stop, do this instead', whenBusy: 'steer' }, context);
    } else {
      await root.abort(context);
      second = await root.submit({ type: 'input', content: 'stop, do this instead' }, context);
    }

    const callReturnedAtMs = Date.now() - startedAtMs;
    const [firstSettled, secondSettled] = await Promise.all([first.wait(context), second.wait(context)]);
    results[way] = {
      messageSentAtMs: sentAtMs,
      callReturnedAtMs,
      requestStartsMs,
      firstInput: `${firstSettled.status}${'reason' in firstSettled ? ` ${String(firstSettled.reason)}` : ''}`,
      secondInput: secondSettled.status,
      secondRequestSaw,
      entries: summarize(await readEntries(storage, root.id)),
    };
    await harness.close(context);
  }

  return results;
}

// Shows who compacts: the library when its automatic compaction is on, and the host when it is
// off, where the host starts each compaction and a hook hands the library the summary to store.
async function probeCompaction(): Promise<unknown> {
  const results: Record<string, unknown> = {};

  for (const way of ['the library summarizes', 'the host supplies the summary'] as const) {
    const faux = fauxProvider();
    const models = createModels();
    models.setProvider(faux.provider);
    const storage = new MemoryStorage();
    const registry = createRegistry();
    const hookCalls: string[] = [];

    if (way === 'the host supplies the summary') {
      registry.install(
        defineExtension({
          name: 'host-compaction',
          hooks: [
            hook(CompactionTask, {
              beforeCompact: (compaction) => {
                hookCalls.push(`${compaction.reason}: ${compaction.entries.length} entries, first kept ${compaction.firstKept}`);

                return { kind: 'summary', summary: 'A summary that the host wrote.' };
              },
            }),
          ],
        }),
      );
    }

    const harness = await Harness.open(
      storage,
      { models, registry, settings: { compaction: { enabled: false, keepRecentTokens: 10 } } },
      context,
    );
    const model = faux.getModel();
    const root = await harness.root(context, { agent: { model: { provider: model.provider, modelId: model.id } } });
    const modelCalls: string[] = [];
    faux.setResponses(
      Array.from({ length: 12 }, () => (transcript: { messages: readonly { role: string; content: unknown }[] }) => {
        const last = JSON.stringify(transcript.messages.at(-1)?.content ?? '');
        modelCalls.push(last.slice(0, 60));

        return fauxAssistantMessage([fauxText(`An answer of some length to turn ${modelCalls.length}. `.repeat(8))]);
      }),
    );

    for (const turn of [1, 2, 3]) {
      const submission = await root.submit({ type: 'input', content: `question ${turn} `.repeat(20) }, context);
      await submission.wait(context);
    }

    const callsBefore = modelCalls.length;
    const taskID = await root.compact(undefined, context);
    const compaction = await Promise.race([
      harness.waitForTask(taskID, context).then((value) => JSON.stringify(value).slice(0, 200)),
      Bun.sleep(15_000).then(() => 'no result in 15 s'),
    ]);
    const after = await root.submit({ type: 'input', content: 'one more question' }, context);
    await after.wait(context);
    const entries = await readEntries(storage, root.id);

    results[way] = {
      automaticCompaction: 'off',
      compaction,
      modelCallsForTheSummary: modelCalls.length - callsBefore - 1,
      hookCalls,
      storedSummary: JSON.stringify(entries.find((entry) => entry.kind === 'pi.compaction')?.model ?? null).slice(0, 160),
      entries: summarize(entries),
    };
    await harness.close(context);
  }

  return results;
}

const probes: Record<string, () => Promise<unknown>> = {
  owners: probeTwoOwners,
  crash: probeCrashBesideStream,
  interrupt: probeInterrupt,
  compaction: probeCompaction,
};

if (process.argv[2] === 'crash-child') {
  await runCrashChild(process.argv[3] ?? '');
} else {
  mkdirSync(runsFolder, { recursive: true });

  for (const name of process.argv.slice(2)) {
    const result = await probes[name]?.();
    writeFileSync(join(runsFolder, `probe-${name}.json`), JSON.stringify(result, null, 2));
    console.log(name, JSON.stringify(result, null, 2));
  }

  process.exit(0);
}
