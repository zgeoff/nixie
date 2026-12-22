import { defineFeature, done } from '@heynixie/kernel';
import type { ActionResult, SubjectRef, WiredTx } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { lateResult, text, threads } from '@heynixie/threads';
import type { Message } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type {
  ContextSource,
  IdleWake,
  RequestVerdict,
  ToolHolder,
  ToolOutcome,
  ToolUse,
} from '../../types.ts';
import { agent } from '../service/agent.ts';
import type { MessageReader } from '../service/types.ts';
import type { Outage } from '../turn/types.ts';
import type { LoopUpdate } from '../types.ts';
import { buildScriptedProvider } from './build-scripted-provider.ts';

// What a start of the garden may change from the one before it.
export interface GardenStart {
  readonly persona: string;
  readonly appVersion: string;
  readonly outage: Outage | null;

  // Whether the garden has the operation that plants, beside the one that digs.
  readonly hasPlanting: boolean;

  // What the surface adds to the name of each bed, as one that reads an input another way does.
  readonly bedSuffix: string;
}

export interface GardenOptions extends Partial<GardenStart> {
  readonly contextWindow?: number;
  readonly slots?: number;
  readonly idleWake?: IdleWake;
  readonly readContext?: () => readonly ContextSource[];
  readonly onRequestEnded?: () => RequestVerdict;

  // The operations the user is asked about first.
  readonly asks?: readonly string[];
}

// Code that runs at a point of a step, such as one that crashes the host there.
interface GardenHooks {
  // As a step reads a message, before it keeps the turn that the message opens.
  reading?: (reader: MessageReader) => Promise<void>;

  // Before the use of a tool begins its action, and after the action is over.
  asking?: () => Promise<void>;
  acted?: () => Promise<void>;
  digging?: () => Promise<void>;

  // As the model of an open turn is read.
  choosing?: () => Promise<void>;
  replied?: () => Promise<void>;

  // What the results of tools copy words from.
  quotes?: readonly SubjectRef[];
}

// A feature whose threads a scripted model runs through the agent service, on a host that can crash.
// The bed is a thread that is there for good, and plant starts one with a run.
export async function startGarden(options: GardenOptions = {}) {
  const scripted = buildScriptedProvider();
  const updates: LoopUpdate[] = [];
  const dug: string[] = [];
  const looks = { count: 0 };
  const hooks: GardenHooks = {};
  const model = { isSet: true };

  let facts: GardenStart = {
    persona: options.persona ?? 'You tend a garden.',
    appVersion: options.appVersion ?? '2.0.0',
    outage: options.outage ?? null,
    hasPlanting: options.hasPlanting ?? false,
    bedSuffix: options.bedSuffix ?? '',
  };

  const build = () => {
    const garden = buildGarden({ options, hooks, dug, looks, facts });

    const service = threads.create({
      actorID: 'assistant',
      userID: 'owner',
      operationsFor: () => Object.keys(garden.feature.operations),
      isKindNamed: () => true,
      wakeLimit: { times: 20, tells: 'bed' },
    });

    const running = agent.create({
      harness: () => scripted.provider,
      readModel: async () => {
        await hooks.choosing?.();

        const chosen = {
          profile: null,
          contextWindow: options.contextWindow ?? 200_000,
          send: () => Promise.reject(new Error('the scripted model sends nothing')),
        };

        return model.isSet ? chosen : null;
      },
      buildSurface: () => ({
        readTools: () =>
          Promise.resolve((holder) => ({
            specs: () =>
              holder.capability.list().map((listing) => ({
                name: listing.toolName,
                description: listing.description,
                inputSchema: {},
              })),
            use: makeGardenUse(holder, hooks, facts.bedSuffix),
          })),
        wordMessage: async (message, reader) => {
          await hooks.reading?.(reader);

          return {
            messageID: message.id,
            atMs: message.atMs,
            from: pickAuthor(message, reader.threadID),
            ...(message.from.kind === 'actor' || message.from.kind === 'user'
              ? {}
              : { messageType: 'message' }),
            text: wordValue(message, (operation) => reader.findOperation(operation)?.description),
            source: { type: 'threads.message', id: message.id },
          };
        },
      }),
      readContext: () => Promise.resolve(options.readContext?.() ?? []),
      contextOperations: ['garden.look'],
      zone: 'UTC',
      ownerName: 'Robin',
      onUpdate: (update) => {
        updates.push(update);
      },
      appVersion: facts.appVersion,
      outage: facts.outage,
    });

    return {
      ...garden,
      running,
      outbox: service.outbox,
      services: [service, running] as const,
    };
  };

  let parts = build();

  let testHost = await startTestHost({
    features: [parts.feature],
    services: parts.services,
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
    workers: 'running',
    policy: (_wired, input) => {
      const kind = options.asks?.includes(input.operation) === true ? 'ask' : 'allow';

      return Promise.resolve({ kind, reason: { text: 'The garden says so.', credits: [] } });
    },
    outbox: (wired, notice) => parts.outbox(wired, notice),
  });

  const write = (work: (wired: WiredTx) => Promise<unknown>) =>
    testHost.write(parts.feature, async (tx) => {
      await work(tx.wired);
    });

  await write((wired) => parts.work.open(wired, { id: 'bed', name: 'Bed', cause: [] }));

  const starting: { next: Promise<unknown> } = { next: Promise.resolve() };

  const crash = (next: Partial<GardenStart> = {}) => {
    facts = { ...facts, ...next };

    const crashed = testHost;

    parts = build();

    const begin = async () => {
      testHost = await crashed.crash([parts.feature], parts.services);
    };

    starting.next = begin();

    // The crashed host's own work never goes on.
    return new Promise<void>(() => {});
  };

  const readTranscript = async () => {
    const read = await testHost.capability().actByName('agent.transcript', { threadID: 'bed' });

    invariant(read.kind === 'done', 'the transcript read was refused');

    return z.array(z.object({ kind: z.string(), text: z.string().nullable() })).parse(read.value);
  };

  let deliveredCount = 0;

  const deliver = async (threadID: string, words: string, wake: boolean | { atMs: number }) => {
    deliveredCount += 1;

    const key = `words-${String(deliveredCount)}`;
    const messageID = { value: '' };

    await write(async (wired) => {
      const delivered = await parts.messages.deliver(wired, threadID, 'text', {
        key,
        value: { text: words },
        copies: [],
        wake,
        from: { action: { id: key, actor: { id: 'owner', label: 'you' }, cause: [] } },
      });

      invariant(delivered.kind === 'accepted', `the message was ${delivered.kind}`);

      messageID.value = delivered.messageID;
    });

    return messageID.value;
  };

  return {
    requests: scripted.requests,
    script: scripted.push,
    updates,

    // Each bed dug outside nixie, in order.
    dug,
    hooks,
    model,
    clock: testHost.clock,
    settle: () => waitForQuiet(),
    say: (words: string, wake: boolean | { atMs: number } = true) => deliver('bed', words, wake),
    sayTo: (threadID: string, words: string) => deliver(threadID, words, true),

    // Starts a thread that works for a run.
    plant: (threadID: string) =>
      write(async (wired) => {
        await parts.work.open(wired, { id: threadID, name: threadID, cause: [] });

        await parts.work.begin(wired, threadID, {
          run: { type: 'garden.season', id: `run-${threadID}` },
        });
      }),
    stopRun: (threadID: string) =>
      write((wired) => parts.work.stop(wired, threadID, { leave: 'resting' })),
    interrupt: () => write((wired) => parts.work.interrupt(wired, 'bed')),
    interruptByName: () => testHost.capability().actByName('agent.interrupt', { threadID: 'bed' }),
    startFresh: () => write((wired) => parts.work.startFresh(wired, 'bed')),
    startFreshAndCrash: () =>
      write(async (wired) => {
        await parts.work.startFresh(wired, 'bed');

        await crash();
      }),
    forget: (messageID: string) =>
      write((wired) => parts.work.forgetMessage(wired, 'bed', messageID)),
    forgetAndCrash: async (messageID: string) => {
      await write((wired) => parts.work.forgetMessage(wired, 'bed', messageID));
      await crash();
    },
    crash,
    waitForStart: async () => {
      await starting.next;
      await waitForQuiet();
    },

    // Stops the host, and starts the next one once the clock reads the time.
    sleepUntil: async (atMs: number, next: Partial<GardenStart>) => {
      facts = { ...facts, ...next };
      parts = build();

      const clock = testHost.clock;
      const restarting = testHost.restart([parts.feature], parts.services);

      clock.advance(atMs - clock.now());

      testHost = await restarting;

      await waitForQuiet();
    },
    restart: async (next: Partial<GardenStart> = {}) => {
      facts = { ...facts, ...next };
      parts = build();

      testHost = await testHost.restart([parts.feature], parts.services);

      await waitForQuiet();
    },
    approve: async () => {
      const read = await testHost.capability().act('kernel.questions', { state: 'open' });

      invariant(read.kind === 'done', 'the questions read was refused');

      const [question] = read.value;

      invariant(question?.description.kind === 'drawn', 'no question is open');

      await testHost.capability().act('kernel.answer', {
        questionID: question.id,
        choice: 'approve',
        seenDescriptionVersion: question.description.version,
      });

      await waitForQuiet();
    },
    pause: () => testHost.capability().act('kernel.pause', {}),
    resume: () => testHost.capability().act('kernel.resume', {}),
    readRetry: () => parts.running.readRetry('bed'),
    readLog: () =>
      testHost.read(parts.feature, async (tx) => {
        const rows = await tx.db.selectFrom('garden_log').select('line').orderBy('seq').execute();

        return rows.map((row) => row.line);
      }),
    readRecordKinds: async () => {
      const entries = await readTranscript();

      return entries.map((entry) => entry.kind);
    },

    // The words of each record that still has any.
    readRecordTexts: async () => {
      const entries = await readTranscript();

      return entries.flatMap((entry) => entry.text ?? []);
    },
  };
}

interface GardenParts {
  readonly options: GardenOptions;
  readonly hooks: GardenHooks;
  readonly dug: string[];
  readonly looks: { count: number };
  readonly facts: GardenStart;
}

const BED = z.object({ bed: z.string() });

interface GardenTables {
  readonly garden_log: { seq: number; line: string };
}

interface GardenScope {
  readonly name: 'garden';
  readonly tables: GardenTables;
  readonly subjects: 'garden.season' | 'garden.bed';
}

function buildGarden(parts: GardenParts) {
  const options = parts.options;
  const hooks = parts.hooks;
  const dug = parts.dug;
  const facts = parts.facts;
  const onRequestEnded = options.onRequestEnded;

  const work = agent.modelThreads.use<GardenScope>({
    slots: options.slots ?? 1,
    renderSystem: () => Promise.resolve(facts.persona),
    ...(options.idleWake === undefined ? {} : { idleWake: options.idleWake }),
    onReplied: async (tx, reply) => {
      await tx.append({
        kind: 'garden.logged',
        subject: tx.newSubject('garden.bed'),
        clear: { line: `said: ${reply.text}` },
      });

      await hooks.replied?.();

      return [];
    },
    onTurnEnded: async (tx, end) => {
      await tx.append({
        kind: 'garden.logged',
        subject: tx.newSubject('garden.bed'),
        clear: {
          line: end.failure === null ? `turn ${end.outcome}` : `turn failed: ${end.failure.text}`,
        },
      });
    },
    ...(onRequestEnded === undefined
      ? {}
      : { onRequestEnded: () => Promise.resolve(onRequestEnded()) }),
  });

  const messages = threads.messages.use({});

  const kit = defineFeature<GardenTables>()({
    name: 'garden',
    subjects: { season: { shortIDPrefix: 'sea' }, bed: { shortIDPrefix: 'bed' } },
    migrations: [
      {
        name: 'create-log',
        up: (db) =>
          db.schema
            .createTable('garden_log')
            .addColumn('seq', 'integer', (column) => column.primaryKey())
            .addColumn('line', 'text', (column) => column.notNull())
            .execute(),
      },
    ],
    uses: { messages, work },
  });

  const dig = kit.operation({
    description: 'Digs a bed.',
    input: BED,
    output: z.string(),
    impact: pickImpact,
    describe: (input) => ({ sentence: `Dig the ${input.bed} bed`, fields: [] }),
    prepare: async (input) => {
      dug.push(input.bed);

      await hooks.digging?.();

      return input.bed;
    },
    apply: (_tx, _input, bed) => done(`The ${bed} bed is dug.`),
  });

  const plant = kit.operation({
    description: 'Plants a bed.',
    input: BED,
    output: z.string(),
    impact: pickImpact,
    describe: (input) => ({ sentence: `Plant the ${input.bed} bed`, fields: [] }),
    apply: (_tx, input) => done(`The ${input.bed} bed is planted.`),
  });

  const look = kit.operation({
    description: 'Looks over the garden.',
    input: z.object({}),
    output: z.string(),
    impact: pickImpact,
    describe: () => ({ sentence: 'Look over the garden', fields: [] }),
    apply: () => {
      parts.looks.count += 1;

      return done(`The beans are up, on look ${String(parts.looks.count)}.`);
    },
  });

  const log = kit.projection({
    name: 'log',
    version: '1',
    kinds: ['garden.logged'],
    reset: async (db) => {
      await db.deleteFrom('garden_log').execute();
    },
    apply: async (db, event) => {
      const logged = z.object({ line: z.string() }).parse(event.clear);

      await db.insertInto('garden_log').values({ seq: event.seq, line: logged.line }).execute();
    },
    forget: () => Promise.resolve(),
  });

  const feature = kit.feature({
    operations: {
      'garden.dig': dig,
      'garden.look': look,
      ...(facts.hasPlanting ? { 'garden.plant': plant } : {}),
    },
    projections: [log],
  });

  return { feature, work, messages };
}

function pickImpact() {
  return {
    changesData: true,
    undoable: true,
    destinations: [],
    widensAccess: false,
  };
}

function makeGardenUse(
  holder: ToolHolder,
  hooks: GardenHooks,
  bedSuffix: string,
): (use: ToolUse) => Promise<ToolOutcome> {
  return async (use) => {
    const listing = holder.capability.list().find((candidate) => candidate.toolName === use.name);

    invariant(listing !== undefined, `the garden has no tool named ${use.name}`);

    await hooks.asking?.();

    const input = BED.parse(use.input);

    const result = await holder.capability.actByName(listing.operation, {
      bed: `${input.bed}${bedSuffix}`,
    });

    await hooks.acted?.();

    return { ...toOutcome(result), sources: hooks.quotes ?? [] };
  };
}

function toOutcome(result: ActionResult): ToolOutcome {
  return {
    kind: result.kind,
    text: wordResult(result),
    isError: result.kind !== 'done',
    sources: [],
    isPrivate: false,
  };
}

function wordResult(result: ActionResult): string {
  if (result.kind === 'done') {
    return String(result.value);
  }

  return result.kind === 'failed' ? result.reason : `The action is ${result.kind}.`;
}

function pickAuthor(message: Message, threadID: string) {
  if (message.from.kind === 'thread' && message.from.threadID === threadID) {
    return 'assistant';
  }

  return message.from.kind === 'feature' ? 'sender' : 'owner';
}

function wordValue(
  message: Message,
  findDescription: (operation: string) => string | undefined,
): string | null {
  if (message.value === null) {
    return null;
  }

  if (text.is(message)) {
    return message.value.text;
  }

  return lateResult.is(message)
    ? `Late: ${findDescription(message.value.operation) ?? 'gone'} ${wordResult(message.value.result)}`
    : `A message of type ${message.type}`;
}
