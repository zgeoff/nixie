import type { JsonObject, ReadTx, WiredRead, WiredTx } from '@heynixie/kernel';
import { startTestHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { threads } from '@heynixie/threads';
import type { Message } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { AGENT_THREAD_TYPE } from '../../constants.ts';
import type { PricedRequest } from '../../types.ts';
import { createModelWords } from '../../words/create-model-words.ts';
import type { Answered, Ask } from '../asks/types.ts';
import type { ToolUseQuery, TurnFailureQuery } from '../reads/types.ts';
import { createAgentService } from '../service/create-agent-service.ts';
import type { AgentService, ChosenModel, ModelRequestEnd, ModelTurnEnd } from '../service/types.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope, LoopUpdate } from '../types.ts';
import { buildFakeFiles } from './build-fake-files.ts';
import { buildGardenAsks } from './build-garden-asks.ts';
import { buildGardenSurface } from './build-garden-surface.ts';
import { buildGarden } from './build-garden.ts';
import { buildScriptedProvider } from './build-scripted-provider.ts';
import type { ScriptedReply } from './build-scripted-provider.ts';
import { buildScriptedSurface } from './build-scripted-surface.ts';
import { pickConnectedSeq } from './pick-connected-seq.ts';
import { pickGardenHarness } from './pick-garden-harness.ts';
import { toGardenOrigin } from './to-garden-origin.ts';
import type {
  GardenHooks,
  GardenModel,
  GardenOptions,
  GardenRecord,
  GardenStart,
} from './types.ts';

type SendThrough = ChosenModel<unknown>['send'];

// A feature whose threads a scripted model runs through the agent service, on a host that can crash.
// The bed is a thread that is there for good, and plant starts one with a run.
export async function startGarden(options: GardenOptions = {}) {
  const scripted = buildScriptedProvider();
  const updates: LoopUpdate[] = [];
  const dug: string[] = [];
  const ordered: string[] = [];
  const looks = { count: 0 };
  const hooks: GardenHooks = { files: new Map(), attached: new Map() };
  const surface = buildScriptedSurface(options.tools ?? []);
  const turnEnds: ModelTurnEnd[] = [];
  const requestEnds: ModelRequestEnd[] = [];
  const priced: PricedRequest[] = [];
  const sentBodies: string[] = [];
  const secret = options.secret;

  const sendBytes: SendThrough = async (_network, _url, init) => {
    const body = await new Response(init.body ?? null).text();

    sentBodies.push(body);

    return new Response('{}');
  };

  // The user's zone, which a test changes as the user would.
  const zone = { name: 'UTC' };

  const model: GardenModel = {
    isSet: true,
    name: 'greenhouse-1',
    waitsFor: null,
    contextWindow: options.contextWindow ?? 200_000,
    canLoadTools: true,
    provider: 'greenhouse',
    refused: new Set(),
    connectedSeqs: new Map(),
    isAllowed: true,
  };

  let facts: GardenStart = {
    persona: options.persona ?? 'You tend a garden.',
    systemRest: options.systemRest ?? '',
    ...(options.promptVersion === undefined ? {} : { promptVersion: options.promptVersion }),
    appVersion: options.appVersion ?? '2.0.0',
    outage: options.outage ?? null,
    hasPlanting: options.hasPlanting ?? false,
    bedSuffix: options.bedSuffix ?? '',
  };

  const createParts = () => {
    const garden = buildGarden({
      options,
      hooks,
      dug,
      ordered,
      looks,
      facts,
      turnEnds,
      requestEnds,
    });

    const operations = Object.keys(garden.feature.operations);

    const service = threads.create({
      actorID: 'assistant',
      userID: 'owner',
      operationsFor: () => [...operations, ...(extra?.operations ?? [])],
      isKindNamed: () => true,
      wakeLimit: { times: 20, tells: 'bed' },
    });

    const running: AgentService = createAgentService<unknown>({
      harness: pickGardenHarness(options, options.provider ?? scripted.provider),
      ...(options.guests === undefined ? {} : { guest: options.guests.guest }),
      model: {
        readModel: async (_wired, asked) => {
          await hooks.choosing?.();

          if (model.waitsFor !== null) {
            return model.waitsFor;
          }

          if (!model.isSet) {
            return { kind: 'model', provider: null, text: 'No model is chosen yet.' };
          }

          const choice = asked.inTurn ?? {
            provider: model.provider,
            model: model.name,
            effort: 'high',
          };

          if (model.refused.has(choice.provider)) {
            return {
              kind: 'model',
              provider: choice.provider,
              text: `The ${choice.provider} refused its key.`,
            };
          }

          return {
            kind: 'ready',
            provider: choice.provider,
            choice,
            profile: null,
            model: choice.model,
            contextWindow: model.contextWindow,
            canLoadTools: model.canLoadTools,
            ...pickConnectedSeq(model.connectedSeqs, choice.provider),
            isPriced: true,
            ...(options.pictures === undefined ? {} : { pictures: options.pictures }),
            reaches: [{ origin: toGardenOrigin(choice.provider) }],
            send: sendBytes,
          };
        },
        ...(options.onRequestSent === undefined
          ? {}
          : {
              onRequestSent: (sent, transactions) =>
                Promise.resolve(options.onRequestSent?.(sent, transactions)),
            }),
        wakesOn: ['garden.gate'],
        onRequestPriced: (_wired, end) => {
          priced.push(end);

          if (end.error === 'auth') {
            model.refused.add(end.provider);
          }

          options.onRequestPriced?.(end);

          return Promise.resolve();
        },
        asks: buildGardenAsks({ model, send: sendBytes, atOnce: options.asksAtOnce }),
      },
      watchedThreadID: 'bed',
      scrubber: {
        scrubText: (text) => (secret === undefined ? text : text.replaceAll(secret, '[secret]')),
        scanText: (text) =>
          secret !== undefined && text.includes(secret) ? { rule: 'known-secret' } : null,
      },
      onTranscriptOpened: (_wired, opened) => Promise.resolve(options.onTranscriptOpened?.(opened)),
      ...(options.loop === undefined ? {} : { loop: options.loop }),
      ...(options.silentAfterMs === undefined ? {} : { silentAfterMs: options.silentAfterMs }),
      openSurfaces: () =>
        buildGardenSurface({
          hooks,
          scripted: surface,
          scriptedNames: (options.tools ?? []).map((tool) => tool.name),
          bedSuffix: facts.bedSuffix,
        }),
      files: buildFakeFiles(hooks.files),
      pickLiveToolResults: () => extra?.liveToolResults,
      ...(options.threadPictures === undefined
        ? {}
        : { pictureLimits: { garden: options.threadPictures } }),
      readContext: () => Promise.resolve(options.readContext?.() ?? []),
      listContextOperations: (): readonly string[] => contextOperations,
      words: createModelWords({ readZone: () => Promise.resolve(zone.name), files: null }),
      ownerName: 'Robin',
      onUpdate: (update) => {
        updates.push(update);
      },
      appVersion: facts.appVersion,
      outage: facts.outage,
    });

    // Below the agent, as a distribution lists them, so a service that asks while it is made throws.
    const contextOperations = ['garden.look'];
    const extra = options.buildFeatures?.(running);

    return {
      ...garden,
      running,
      outbox: service.outbox,
      features: [garden.feature, ...(extra?.features ?? [])],
      services: [
        service,
        running,
        ...(options.guests ? [options.guests.service] : []),
        ...(extra?.services ?? []),
      ],
    };
  };

  let parts = createParts();

  let testHost = await startTestHost({
    ...(options.log === undefined ? {} : { log: options.log }),
    features: parts.features,
    services: parts.services,
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
    ],
    workers: 'running',
    policy: (_wired, input) => {
      const isGreenhouse = input.impact.destinations.some(
        (place) => place.id === 'models.garden.test',
      );

      if (input.check.kind === 'reach' && isGreenhouse && !model.isAllowed) {
        return Promise.resolve({
          kind: 'deny',
          reason: { text: 'The gate is shut.', credits: [] },
        });
      }

      const kind = options.asks?.includes(input.operation) === true ? 'ask' : 'allow';

      return Promise.resolve({ kind, reason: { text: 'The garden says so.', credits: [] } });
    },
    outbox: (wired, notice) => parts.outbox(wired, notice),
  });

  const write = (work: (wired: WiredTx) => Promise<unknown>) =>
    testHost.write(parts.feature, async (tx) => {
      await work(tx.wired);
    });

  await write((wired) => parts.work.open(wired, { id: 'bed', cause: [] }));

  const starting: { next: Promise<unknown> } = { next: Promise.resolve() };

  const setCrash = (next: Partial<GardenStart>) => {
    facts = { ...facts, ...next };

    const crashed = testHost;

    parts = createParts();

    const begin = async () => {
      testHost = await crashed.crash(parts.features, parts.services);
    };

    starting.next = begin();
  };

  const crash = (next: Partial<GardenStart> = {}) => {
    setCrash(next);

    // The crashed host's own work never goes on.
    return new Promise<void>(() => {});
  };

  const readTranscript = async () => {
    const read = await testHost.capability().actByName('agent.transcript', { threadID: 'bed' });

    invariant(read.kind === 'done', 'the transcript read was refused');

    return z.array(z.object({ kind: z.string(), text: z.string().nullable() })).parse(read.value);
  };

  let deliveredCount = 0;

  // A copy is made before a start on it, so the threads it holds are older than the restore.
  const writeRestoredFrom = (copyID: string) => {
    testHost.clock.advance(1);

    return testHost.writeRestored({ copyID, takenAtMs: 0 });
  };

  const deliver = (
    threadID: string,
    words: string,
    wake: boolean | { atMs: number },
    isFromOwner: boolean,
  ) => {
    deliveredCount += 1;

    const key = `words-${String(deliveredCount)}`;

    return testHost.write(parts.feature, async (tx) => {
      const delivered = await parts.messages.deliver(tx.wired, threadID, 'text', {
        key,
        value: { text: words },

        wake,
        ...(isFromOwner
          ? { from: { action: { id: key, actor: { id: 'owner', label: 'you' }, cause: [] } } }
          : {}),
      });

      invariant(delivered.kind === 'accepted', `the message was ${delivered.kind}`);

      return delivered.messageID;
    });
  };

  return {
    requests: scripted.requests,
    script: scripted.push,

    // Queues an answer that streams until the test releases it.
    scriptHeld: (reply: ScriptedReply) => {
      const entered = Promise.withResolvers<void>();
      const gate = Promise.withResolvers<void>();

      scripted.push({
        ...reply,
        gate: gate.promise,
        when: () => {
          entered.resolve();

          return true;
        },
      });

      return {
        entered: entered.promise,
        release: () => {
          gate.resolve();
        },
      };
    },

    // Each use of a tool from the script, in order.
    uses: surface.uses,
    turnEnds,
    requestEnds,

    sentBodies,
    act: (operation: string, input: JsonObject, reach?: readonly string[]) =>
      testHost.capability(reach).actByName(operation, input),
    readPorts: <T>(work: (wired: WiredRead) => Promise<T>) => testHost.host.readPorts(work),

    ask: (question: Partial<Ask> = {}): Promise<Answered> =>
      parts.questions.ask({
        role: 'small',
        system: 'You name what is in a bed.',
        prompt: 'What is in the bed?',
        maxTokens: 200,
        signal: new AbortController().signal,
        ...question,
      }),

    readTurnFailures: (query: TurnFailureQuery) =>
      testHost.read(parts.feature, (tx) => parts.running.readTurnFailures(tx.wired, query)),
    readToolUses: (query: ToolUseQuery) =>
      testHost.read(parts.feature, (tx) => parts.running.readToolUses(tx.wired, query)),

    wordForUser: (message: Message) =>
      testHost.read(parts.feature, (tx) => parts.running.wordForUser(tx.wired, message, 'bed')),
    readThreadModel: (threadID: string) =>
      testHost.read(parts.feature, (tx) => parts.running.readThreadModel(tx.wired, threadID)),
    readTurnState: (threadID: string) =>
      testHost.read(parts.feature, (tx) => parts.work.readTurnState(tx.wired, threadID)),
    readTranscriptRef: (threadID: string | null) =>
      testHost.read(parts.feature, (tx) =>
        parts.running.readTranscript(tx.wired, {
          cause: threadID === null ? [] : [{ type: 'threads.thread', id: threadID }],
        }),
      ),
    readTurns: (sinceMs = 0, untilMs?: number) =>
      testHost.capability().actByName('agent.turns', {
        threadID: 'bed',
        sinceMs,
        ...(untilMs === undefined ? {} : { untilMs }),
      }),

    readResults: (input: JsonObject, threadID: string | null = 'bed') =>
      testHost
        .capability(undefined, {
          cause: threadID === null ? [] : [{ type: 'threads.thread', id: threadID }],
        })
        .actByName('agent.read-results', input),

    priced,
    updates,

    connect: (provider: string) => {
      model.refused.delete(provider);

      return testHost.write(parts.feature, async (tx) => {
        await tx.append({ kind: 'garden.opened', subject: tx.newSubject('garden.gate') });

        const connectedSeq = await tx.readHeadSeq();

        model.connectedSeqs.set(provider, connectedSeq);
      });
    },

    dug,

    ordered,
    hooks,
    model,
    zone,
    clock: testHost.clock,
    settle: () => waitForQuiet(),
    say: (words: string, wake: boolean | { atMs: number } = true) =>
      deliver('bed', words, wake, true),
    sayTo: (threadID: string, words: string, wake: true | { atMs: number } = true) =>
      deliver(threadID, words, wake, true),

    tell: (words: string, wake = true) => deliver('bed', words, wake, false),

    // Work that ends the batch it is read in.
    assign: (words: string) =>
      write((wired) =>
        parts.messages.deliver(wired, 'bed', 'chore', {
          key: `chore-${words}`,
          value: { text: words },

          wake: true,
        }),
      ),

    // Starts a thread that works for a run. It may do no more of an action than maxActions gives.
    plant: (threadID: string, maxActions: Readonly<Record<string, number>> = {}) =>
      write(async (wired) => {
        await parts.work.open(wired, { id: threadID, cause: [] });

        await parts.work.begin(wired, threadID, {
          run: { type: 'garden.season', id: `run-${threadID}` },
          maxActions,
        });
      }),

    // Opens another thread that is there for good.
    openPlot: (threadID: string) =>
      write((wired) => parts.work.open(wired, { id: threadID, cause: [] })),
    plantAgain: (threadID: string, runID: string) =>
      write((wired) =>
        parts.work.begin(wired, threadID, { run: { type: 'garden.season', id: runID } }),
      ),
    stopRun: (threadID: string) =>
      write((wired) => parts.work.stop(wired, threadID, { leave: 'ended' })),
    finish: (threadID: string, leave: 'ended' | 'open') =>
      write((wired) => parts.work.finish(wired, threadID, { leave })),
    interrupt: () => write((wired) => parts.work.interrupt(wired, 'bed')),
    interruptByName: () => testHost.capability().actByName('agent.interrupt', { threadID: 'bed' }),
    startFresh: () => write((wired) => parts.work.startFresh(wired, 'bed')),
    startFreshAndCrash: () =>
      write(async (wired) => {
        await parts.work.startFresh(wired, 'bed');

        await crash();
      }),
    forget: (messageID: string, threadID = 'bed') =>
      write((wired) => parts.work.forgetMessage(wired, threadID, messageID)),
    forgetTranscript: (id: string) =>
      testHost.capability().act('kernel.forget', { subject: { type: AGENT_THREAD_TYPE, id } }),
    forgetAction: (id: string) =>
      testHost.capability().act('kernel.forget', { subject: { type: 'kernel.action', id } }),
    forgetAndCrash: async (messageID: string) => {
      await write((wired) => parts.work.forgetMessage(wired, 'bed', messageID));
      await crash();
    },
    crash,

    // Crashes the host from outside a step, and waits for the next start.
    crashNow: async () => {
      setCrash({});

      await starting.next;
      await waitForQuiet();
    },
    waitForStart: async () => {
      await starting.next;
      await waitForQuiet();
    },

    // Stops the host, and starts the next one once the clock reads the time.
    sleepUntil: async (atMs: number, next: Partial<GardenStart>) => {
      facts = { ...facts, ...next };
      parts = createParts();

      const clock = testHost.clock;
      const restarting = testHost.restart(parts.features, parts.services);

      clock.advance(atMs - clock.now());

      testHost = await restarting;

      await waitForQuiet();
    },
    restart: async (next: Partial<GardenStart> = {}) => {
      facts = { ...facts, ...next };
      parts = createParts();

      testHost = await testHost.restart(parts.features, parts.services);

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

    // Holds the bed alone, whatever holds nixie.
    pauseThread: () =>
      testHost.capability().act('kernel.pause', { only: { type: 'threads.thread', id: 'bed' } }),
    resumeThread: () =>
      testHost.capability().act('kernel.resume', { only: { type: 'threads.thread', id: 'bed' } }),
    checkHealth: () => parts.running.healthCheck.check(new AbortController().signal),

    // Holds nixie as a start on a restored store does, until the user resumes.
    writeRestored: () => writeRestoredFrom('copy-1'),
    writeRestoredFrom,
    readOpenTurnID: () => parts.running.readOpenTurnID('bed'),
    readRetry: () => parts.running.readRetry('bed'),
    readModelWait: (threadID = 'bed') => parts.running.readModelWait(threadID),
    readOpenedLog: () => testHost.readOpenedLog(),
    readLog: () =>
      testHost.read(parts.feature, async (tx) => {
        const rows = await tx.db.selectFrom('garden_log').select('line').orderBy('seq').execute();

        return rows.map((row) => row.line);
      }),
    readTranscript,
    readRecords: (threadID = 'bed', known: readonly LoopRecord[] = []) =>
      testHost.read(parts.running.owner, (tx) => readThreadRecords(tx, threadID, known)),
    eraseTranscript: (threadID: string) =>
      write((wired) => parts.work.eraseTranscript(wired, threadID)),

    // Adds a record directly to the bed.
    appendRecord: (record: GardenRecord) =>
      testHost.write(parts.running.owner, (tx) =>
        tx.append({
          ...record,
          references: (record.quotes ?? []).map((target) => ({ role: 'quotes', target })),
          subject: { type: AGENT_THREAD_TYPE, id: 'bed' },
        }),
      ),
    readAgent: <T>(work: (tx: ReadTx<LoopScope>) => Promise<T>): Promise<T> =>
      testHost.read(parts.running.owner, work),
    recordStatements: () => testHost.store.recordStatements(),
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
