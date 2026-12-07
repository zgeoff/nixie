import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxThinking,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';
import {
  createRegistry,
  defineExtension,
  defineTool,
  Harness,
  MemoryStorage,
  type Storage,
} from '@earendil-works/pi-durable';
import { obj, str } from '@earendil-works/pi-schema';

// Probes, against a scripted model and an in-memory store, the behaviours nixie's wire needs from a
// harness. Each probe prints what the library did, and `results.md` reads the output.
const context = BACKGROUND_CONTEXT;

interface StoredEntry {
  readonly id: number;
  readonly kind: string;
  readonly model?: readonly {
    readonly role: string;
    readonly content?: unknown;
    readonly stopReason?: string;
    readonly usage?: unknown;
    readonly errorMessage?: string;
  }[];
}

async function readEntries(storage: Storage, conversationID: unknown): Promise<StoredEntry[]> {
  const page = await storage.scanEntries(
    { conversationId: conversationID, order: 'ascending' } as never,
    200,
    undefined,
    context,
  );

  return page.items as unknown as StoredEntry[];
}

function summarize(entries: readonly StoredEntry[]): string[] {
  return entries.map((entry) => {
    const message = entry.model?.[0];
    const content = message?.content;
    const text = typeof content === 'string' ? content : JSON.stringify(content ?? '');

    return `${entry.id} ${entry.kind} ${message?.stopReason ?? ''} ${text.slice(0, 70)}`;
  });
}

function createGate(): { readonly opened: Promise<void>; readonly open: () => void } {
  let open = (): void => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });

  return { opened, open };
}

async function probeForkAtEntry(): Promise<void> {
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  const storage = new MemoryStorage();
  const harness = await Harness.open(storage, { models, registry: createRegistry() }, context);
  const model = faux.getModel();
  const root = await harness.root(context, {
    agent: { model: { provider: model.provider, modelId: model.id } },
  });
  const seen: string[][] = [];
  faux.setResponses(
    ['first answer', 'second answer', 'fork answer'].map((text) => (transcript) => {
      seen.push(transcript.messages.map((message) => `${message.role}`));

      return fauxAssistantMessage([fauxText(text)]);
    }),
  );

  const first = await (await root.submit({ type: 'input', content: 'one' }, context)).wait(context);
  await (await root.submit({ type: 'input', content: 'two' }, context)).wait(context);
  const firstAnswerID = first.status === 'done' && first.type === 'input' ? first.answer : undefined;
  const fork = await root.fork(firstAnswerID as never, { ownership: { kind: 'ownerless' } }, context);
  await (await fork.submit({ type: 'input', content: 'three' }, context)).wait(context);

  console.log('fork at an entry', {
    forkedAt: firstAnswerID,
    rootEntries: summarize(await readEntries(storage, root.id)),
    forkEntries: summarize(await readEntries(storage, fork.id)),
    rolesTheForkRequestHeld: seen[2],
  });
  await harness.close(context);
}

async function probeSteerAndUsage(): Promise<void> {
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  const storage = new MemoryStorage();
  const registry = createRegistry();
  const started = createGate();
  const release = createGate();
  registry.install(
    defineExtension({
      name: 'slow',
      tools: [
        defineTool({
          name: 'wait',
          description: 'Waits',
          parameters: obj({ why: str() }),
          execute: async () => {
            started.open();
            await release.opened;

            return { output: [{ type: 'text', text: 'waited' }] };
          },
        }),
      ],
    }),
  );
  const harness = await Harness.open(storage, { models, registry }, context);
  const model = faux.getModel();
  const root = await harness.root(context, {
    agent: { model: { provider: model.provider, modelId: model.id } },
  });
  const requests: string[][] = [];
  faux.setResponses([
    () => fauxAssistantMessage([fauxToolCall('wait', { why: 'probe' })], { stopReason: 'toolUse' }),
    (transcript) => {
      requests.push(
        transcript.messages.map((message) =>
          message.role === 'user' ? `user:${JSON.stringify(message.content)}` : message.role,
        ),
      );

      return fauxAssistantMessage([fauxThinking('weighing the steer'), fauxText('done')]);
    },
  ]);

  const submission = await root.submit({ type: 'input', content: 'start' }, context);
  await started.opened;
  await root.submit({ type: 'input', content: 'steer: use tea', whenBusy: 'steer' }, context);
  release.open();
  const settled = await submission.wait(context);
  const entries = await readEntries(storage, root.id);

  console.log('a message injected mid-turn', {
    settled: settled.status,
    entries: summarize(entries),
    secondRequestHeld: requests[0],
  });
  console.log('usage and reasoning on a stored answer', {
    lastAnswer: entries.findLast((entry) => entry.kind === 'pi.assistant')?.model?.[0],
  });
  await harness.close(context);
}

async function probeAbortInFlight(): Promise<void> {
  const faux = fauxProvider({ tokensPerSecond: 20 });
  const models = createModels();
  models.setProvider(faux.provider);
  const storage = new MemoryStorage();
  const harness = await Harness.open(storage, { models, registry: createRegistry() }, context);
  const model = faux.getModel();
  const root = await harness.root(context, {
    agent: { model: { provider: model.provider, modelId: model.id } },
  });
  faux.setResponses([() => fauxAssistantMessage([fauxText('word '.repeat(400))])]);

  const submission = await root.submit({ type: 'input', content: 'talk' }, context);
  await Bun.sleep(1500);
  const abortStartedAtMs = Date.now();
  await root.abort(context);
  const abortTookMs = Date.now() - abortStartedAtMs;
  const settled = await submission.wait(context);
  const answer = (await readEntries(storage, root.id)).findLast(
    (entry) => entry.kind === 'pi.assistant',
  )?.model?.[0];

  console.log('an interrupt during a model answer', {
    abortTookMs,
    settled,
    storedStopReason: answer?.stopReason,
    storedTextLength: JSON.stringify(answer?.content ?? '').length,
    fullTextLength: 'word '.repeat(400).length,
  });
  await harness.close(context);
}

async function probeOverflow(isCompactionEnabled: boolean): Promise<void> {
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  const storage = new MemoryStorage();
  const reports: string[] = [];
  const harness = await Harness.open(
    storage,
    {
      models,
      registry: createRegistry(),
      settings: { compaction: { enabled: isCompactionEnabled } },
      onReport: (report) => {
        reports.push(report.kind);
      },
    },
    context,
  );
  const model = faux.getModel();
  const root = await harness.root(context, {
    agent: { model: { provider: model.provider, modelId: model.id } },
  });
  let calls = 0;
  faux.setResponses(
    Array.from({ length: 6 }, () => () => {
      calls += 1;

      return fauxAssistantMessage('', {
        stopReason: 'error',
        errorMessage: 'prompt is too long: 250000 tokens > 200000 maximum',
      });
    }),
  );

  const submission = await root.submit({ type: 'input', content: 'overflow' }, context);
  const settled = await Promise.race([
    submission.wait(context),
    Bun.sleep(20_000).then(() => 'still waiting after 20 s'),
  ]);

  console.log(`a context overflow with compaction ${isCompactionEnabled ? 'on' : 'off'}`, {
    settled,
    modelCalls: calls,
    reports,
    entries: summarize(await readEntries(storage, root.id)),
  });
  await harness.close(context);
}

await probeForkAtEntry();
await probeSteerAndUsage();
await probeAbortInFlight();
await probeOverflow(false);
await probeOverflow(true);
process.exit(0);
