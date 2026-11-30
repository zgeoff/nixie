import { onTestFinished } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { actionsProjection } from '@heynixie/actions';
import { budgetProjections } from '@heynixie/budgets';
import type { Clock } from '@heynixie/clock';
import type { ConnectionsPort } from '@heynixie/connections/runtime';
import { computerTakeoverRecordTopics } from '@heynixie/connectors/computer';
import { imagesRecordTopics } from '@heynixie/connectors/image';
import {
  checkPromptProposal,
  readDefinitionNotices,
  readDefinitionVersion,
} from '@heynixie/definitions';
import { definitionTaskProjections } from '@heynixie/definitions/test-utils';
import type { ErasureRunnerControl } from '@heynixie/log/erasure';
import { makeErasureRunner } from '@heynixie/log/erasure';
import { logProjections, registerRecordTopics } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import type { TestErasureEffects } from '@heynixie/log/test-utils';
import { buildTestErasureEffects, startTestWriter } from '@heynixie/log/test-utils';
import { memoryProjections } from '@heynixie/memory';
import { notebookProjections } from '@heynixie/notebook';
import { placesProjection } from '@heynixie/policy/place';
import { createPlanLoginsHolder, spendProjections } from '@heynixie/spend';
import { buildStubSpendGateway } from '@heynixie/spend/test-utils';
import type { TaskRunnerDefinition } from '@heynixie/tasks/runner';
import { buildTaskRunnerRegistry, conversationRunner, sandboxRunner } from '@heynixie/tasks/runner';
import type { ReadDefinitionVersion, TasksContext } from '@heynixie/tasks/task';
import { tasksProjections } from '@heynixie/tasks/task';
import type { TestDefinitionStore } from '@heynixie/tasks/test-utils';
import {
  buildTestDefinitionStore,
  buildTestRunSettings,
  buildTestTaskRunners,
} from '@heynixie/tasks/test-utils';
import { waitFor } from '@zgeoff/testing';
import type { FakeClock } from '@zgeoff/testing/clock';
import { createFakeClock } from '@zgeoff/testing/clock';
import type { Kysely } from 'kysely';
import invariant from 'tiny-invariant';
import { apiProjections } from '../api/api-projections';
import { createAPIApp } from '../api/create-api-app';
import type { WatchSocketData } from '../computer/create-watch-route';
import { createWatchRoute } from '../computer/create-watch-route';
import { createWatchTickets } from '../computer/create-watch-tickets';
import { collectModuleRecordTopicMaps } from '../live/collect-module-record-topic-maps';
import { createClientRegistry } from '../live/create-client-registry';
import { createPasskeyState } from '../passkey/passkey-state';
import type { ProposalParts } from '../proposal/build-proposal-core-deps';
import { proposalsProjection } from '../proposal/proposals-projection';
import type {
  CleanupRecordSessions,
  ComputerWatchPort,
  ErasureStuckPort,
  RecordForgets,
  ViewNotebookStore,
} from '../types';
import { defaultAPISettings } from '../utils/default-api-settings';
import { registerTestRecordForgets } from './register-test-record-forgets';

type APIContext = Parameters<typeof createAPIApp>[0];

type ViewMemoryStore = NonNullable<ReturnType<Parameters<typeof createAPIApp>[1]['readMemory']>>;

type FoundPrompts = NonNullable<ReturnType<NonNullable<ProposalParts['findPrompts']>>>;

interface TestAPI {
  readonly dataDir: string;

  readonly setMemory: (store: ViewMemoryStore) => void;

  // the prompts in force and their check, which a running nixie sets once its definitions start
  readonly setPrompts: (prompts: FoundPrompts) => void;

  readonly setNotebook: (store: ViewNotebookStore) => void;

  // the stuck forgets that a running nixie reads once its erasure runner starts
  readonly setErasure: (port: ErasureStuckPort) => void;

  // the Google connections that a running nixie sets once its connections start
  readonly setConnections: (port: ConnectionsPort) => void;

  // the read of a Drive pick that a running nixie sets once its Google tools start
  readonly setPickedFiles: (read: NonNullable<APIContext['readPickedFiles']>) => void;

  // the session cleanup that a running nixie gives a record forget once memory starts
  readonly setSessionCleanup: (cleanup: CleanupRecordSessions) => void;

  // what the runner's turn-input removal also does, which a test sets to write a record at the
  // moment that a forget reaches it
  readonly setTurnInputRemoval: (removal: () => Promise<void>) => void;

  // the computer that a watch opens, which a running nixie sets once its computer starts
  readonly setWatch: (open: ReturnType<ComputerWatchPort['readWatch']>) => void;

  // the hold on the desktop that a device session takes, which a running nixie sets with its computer
  readonly setTakeover: (takeover: ReturnType<ComputerWatchPort['readTakeover']>) => void;

  // how many times a request has asked for the hold on the desktop, which says that it reached its
  // handler
  readonly readTakeoverCount: () => number;

  // whether the assistant's browser act runs, which the places page refuses changes during
  readonly setActing: (isActing: boolean) => void;

  // every line the watch route and its relay logged
  readonly logged: readonly string[];

  // the runner that a record and an image forget on, over the log and stores, with effects that
  // touch nothing but the session cleanup that `setSessionCleanup` gives
  readonly runner: ErasureRunnerControl;

  // the calls of its effects, and the fault points that a test arms
  readonly effects: TestErasureEffects;

  // what the runner does to destroy the code sandboxes of a forget, which does nothing until a test
  // sets it
  readonly setSandboxDestroy: (destroy: (callIDs: readonly string[]) => Promise<void>) => void;
  readonly writer: Writer;
  readonly clock: FakeClock;
  readonly context: APIContext;
  readonly definitionStore: TestDefinitionStore;

  // the stub gateway, which the context holds only when the test turns the spending stop on
  readonly spendGateway: ReturnType<typeof buildStubSpendGateway>;

  readonly url: string;
}

interface TestAPIOptions {
  // gives the context a spending stop on a stub gateway, with turn limits of 3 a day (cap 5) and 4 a month
  readonly isSpendOn?: boolean;

  // makes the gateway the meter of each task run that opens
  readonly isGatewayMetered?: boolean;

  // the clock that the log's writer and the spending stop read, the system's when unset
  readonly writerClock?: Clock;

  // the record projections of a feature that the test turns on, which the log folds beside the core's
  readonly projections?: APIContext['log']['projections'];

  // Adds what a feature that the test turns on gives the context, from the log and the clock the
  // context holds.
  readonly extend?: (
    base: Pick<APIContext, 'log' | 'clock'> & { readonly contextClock: FakeClock },
  ) => Pick<APIContext, 'readFeatureProcedures' | 'collectProposalHandlers' | 'readChainSessions'>;

  // the features that nixie.read reports as on, none when unset
  readonly features?: APIContext['features'];

  // The record topics of a feature that the test turns on.
  readonly recordTopics?: readonly Parameters<typeof registerRecordTopics>[1][];

  // Adds the runner of a feature that the test turns on to the registry, from the context that the
  // runner's own context builds on.
  readonly wireRunner?: (base: Omit<TasksContext, 'runners'>) => TaskRunnerDefinition;
}

export async function startTestAPI(
  settings: APIContext['settings'] = defaultAPISettings,
  options: TestAPIOptions = {},
): Promise<TestAPI> {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const dataDir = await mkdtemp(`${tmpdir()}/nixie-api-`);

  stack.defer(() => rm(dataDir, { recursive: true, force: true }));

  const writer = await startTestWriter({
    dataDir,
    ...(options.writerClock === undefined ? {} : { clock: options.writerClock }),
  });

  for (const topics of [
    ...collectModuleRecordTopicMaps(),
    ...(options.recordTopics ?? []),
    computerTakeoverRecordTopics,
    imagesRecordTopics,
  ]) {
    registerRecordTopics(writer, topics);
  }

  stack.defer(() => writer.stop());

  const definitionStore = buildTestDefinitionStore();
  const sessions: { cleanup: CleanupRecordSessions | null } = { cleanup: null };
  const turnInputs: { removal: (() => Promise<void>) | null } = { removal: null };
  const notebook: { store: ViewNotebookStore | null } = { store: null };
  const erasure: { port: ErasureStuckPort | null } = { port: null };
  const connections: { port: ConnectionsPort | null } = { port: null };
  const picked: { read: APIContext['readPickedFiles'] } = { read: undefined };
  const forgets: { handles: RecordForgets | null } = { handles: null };
  const spendGateway = buildStubSpendGateway();

  const watching: {
    open: ReturnType<ComputerWatchPort['readWatch']>;
    takeover: ReturnType<ComputerWatchPort['readTakeover']>;
    takeoverReads: number;
    isActing: boolean;
  } = { open: null, takeover: null, takeoverReads: 0, isActing: false };

  const logged: string[] = [];

  const created = await createTestContext(writer, settings, definitionStore, {
    readNotebook: () => notebook.store,
    readForgets: () => forgets.handles,
    readErasure: () => erasure.port,
    readConnections: () => connections.port,
    readPickedFiles: (connection, files) =>
      picked.read === undefined ? Promise.resolve(null) : picked.read(connection, files),
    readWatch: () => watching.open,
    readTakeover: () => {
      watching.takeoverReads += 1;

      return watching.takeover;
    },
    readIsActing: () => watching.isActing,
    logger: (event, fields) => {
      logged.push(JSON.stringify({ event, fields }));
    },
    spendGateway: options.isSpendOn === true ? spendGateway : null,
    isGatewayMetered: options.isGatewayMetered === true,
    projections: options.projections ?? [],
    extend: options.extend ?? null,
    features: options.features ?? [],
    wireRunner: options.wireRunner ?? null,
  });

  const context = created.context;
  const effects = buildTestErasureEffects();

  const sandboxes: { destroy: (callIDs: readonly string[]) => Promise<void> } = {
    destroy: () => Promise.resolve(),
  };

  const runner = makeErasureRunner({
    log: context.log,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
    effects: {
      ...effects.effects,
      cleanupSessions: async (cause) => {
        if ('recordSequence' in cause) {
          await sessions.cleanup?.({ recordSequence: cause.recordSequence });
        }
      },
      destroySandboxes: (callIDs) => sandboxes.destroy(callIDs),
      removeTurnInputs: async (scope) => {
        await effects.effects.removeTurnInputs(scope);
        await turnInputs.removal?.();
      },
    },
  });

  forgets.handles = registerTestRecordForgets(context, runner);

  const served = startTestApp(context);

  stack.defer(served.stop);

  return {
    dataDir,
    runner,
    effects,
    setSandboxDestroy: (destroy) => {
      sandboxes.destroy = destroy;
    },
    writer,
    clock: context.clock,
    context,
    spendGateway,
    definitionStore,
    url: served.url,
    setMemory: served.setMemory,
    setPrompts: served.setPrompts,
    setNotebook: (store) => {
      notebook.store = store;
    },
    setErasure: (port) => {
      erasure.port = port;
    },
    setConnections: (port) => {
      connections.port = port;
    },
    setPickedFiles: (read) => {
      picked.read = read;
    },
    setSessionCleanup: (cleanup) => {
      sessions.cleanup = cleanup;
    },
    setTurnInputRemoval: (removal) => {
      turnInputs.removal = removal;
    },
    setWatch: (open) => {
      watching.open = open;
    },
    setTakeover: (takeover) => {
      watching.takeover = takeover;
    },
    readTakeoverCount: () => watching.takeoverReads,
    setActing: (isActing) => {
      watching.isActing = isActing;
    },
    logged,
  };
}

interface TestContextDeps {
  readonly readNotebook: NonNullable<APIContext['readNotebook']>;
  readonly readForgets: NonNullable<APIContext['readForgets']>;
  readonly readErasure: NonNullable<APIContext['readErasure']>;
  readonly readConnections: NonNullable<APIContext['readConnections']>;
  readonly readPickedFiles?: APIContext['readPickedFiles'];
  readonly readWatch: ComputerWatchPort['readWatch'];
  readonly readTakeover: ComputerWatchPort['readTakeover'];
  readonly readIsActing: ComputerWatchPort['readIsActing'];
  readonly logger: ComputerWatchPort['logger'];
  readonly spendGateway: ReturnType<typeof buildStubSpendGateway> | null;
  readonly isGatewayMetered: boolean;
  readonly projections: APIContext['log']['projections'];
  readonly extend: NonNullable<TestAPIOptions['extend']> | null;
  readonly features: APIContext['features'];
  readonly wireRunner: ((base: Omit<TasksContext, 'runners'>) => TaskRunnerDefinition) | null;
}

async function createTestContext(
  writer: Writer,
  settings: APIContext['settings'],
  definitionStore: TestDefinitionStore,
  deps: TestContextDeps,
): Promise<{ readonly context: APIContext & { readonly clock: FakeClock } }> {
  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const readStoredVersion: ReadDefinitionVersion = async (db, hash) => {
    const stored = await readDefinitionVersion(db, hash);

    return stored ?? definitionStore.readDefinitionVersion(db, hash);
  };

  const log = {
    writer,
    deploymentKey,
    projections: [
      ...logProjections,
      ...tasksProjections,
      ...definitionTaskProjections,
      actionsProjection,
      ...apiProjections,
      ...memoryProjections,
      ...notebookProjections,
      proposalsProjection,
      ...spendProjections,
      ...budgetProjections,
      placesProjection,
      ...deps.projections,
    ],
  };

  const clock = createFakeClock({ startMs: 1_000_000 });

  const base = {
    log,
    clock,
    logger: deps.logger,
    computerWatch: {
      tickets: createWatchTickets(clock),
      logger: deps.logger,
      readWatch: deps.readWatch,
      readTakeover: deps.readTakeover,
      readIsActing: deps.readIsActing,
    },
    definitions: readTestDefinitions,
    ...(deps.spendGateway === null
      ? {}
      : {
          spend: {
            gateway: deps.spendGateway,
            log,
            clock: writer.clock,
            zone: 'UTC',
            limits: { dayTurns: 3, dayTurnCap: 5, monthTurns: 4 },
            definitions: readTestDefinitions,
            planLogins: createPlanLoginsHolder(),
            display: { currency: 'AUD', readRate: () => Promise.resolve(1.52) },
          },
        }),
    runSettings: buildTestRunSettings({ meter: deps.isGatewayMetered ? 'gateway' : 'records' }),
    readDefinitionNotices: (db: Kysely<unknown>, changeIDs: readonly string[]) =>
      readDefinitionNotices(db, changeIDs, {
        now: writer.clock.now(),
        readZone: () => Promise.resolve('UTC'),
      }),
    readDefinitionRunPolicy: definitionStore.readDefinitionRunPolicy,
    readDefinitionNextFire: definitionStore.readDefinitionNextFire,
    readDefinitionVersion: readStoredVersion,
    settings,
    features: deps.features,
    passkeys: createPasskeyState(),
    clients: createClientRegistry({ clock }),

    readZone: () => Promise.resolve('UTC'),
    readNotebook: deps.readNotebook,
    readForgets: deps.readForgets,
    readErasure: deps.readErasure,
    ...(deps.extend === null ? {} : deps.extend({ log, clock: writer.clock, contextClock: clock })),
    readConnections: deps.readConnections,
    ...(deps.readPickedFiles === undefined ? {} : { readPickedFiles: deps.readPickedFiles }),
  };

  const wired = deps.wireRunner === null ? null : deps.wireRunner(base);

  const context = {
    ...base,
    runners:
      wired === null
        ? buildTestTaskRunners()
        : buildTaskRunnerRegistry({
            definitions: [conversationRunner, sandboxRunner, wired],
            defaultRunner: sandboxRunner,
          }),
  };

  return { context };
}

function readTestDefinitions() {
  return { snapshotHash: 'sha256:test' };
}

function startTestApp(
  context: APIContext,
): Pick<TestAPI, 'url' | 'setMemory' | 'setPrompts'> & { readonly stop: () => Promise<void> } {
  const memory: { store: ViewMemoryStore | null } = { store: null };

  const prompts: { found: FoundPrompts } = {
    found: { readInForce: () => null, checkProposal: checkPromptProposal, wakeExports: () => {} },
  };

  // The device API's tests check the answer, and the definitions' own tests check the seed after it.
  const app = createAPIApp(
    context,
    {
      readMemory: () => memory.store,
      findPrompts: () => ({
        readInForce: () => prompts.found.readInForce(),
        checkProposal: (...args: Parameters<FoundPrompts['checkProposal']>) =>
          prompts.found.checkProposal(...args),
        wakeExports: () => {
          prompts.found.wakeExports?.();
        },
      }),
      runInForceSeed: () => Promise.resolve(),
      readPlaces: () => ({
        log: context.log,
        definitions: context.definitions,
        runInForce: () => Promise.resolve(),
      }),
    },
    () => null,
  );

  const route = createWatchRoute(context);

  const stopping = new AbortController();

  const answerRequest = (
    request: Request,
    server: Bun.Server<WatchSocketData>,
  ): Promise<Response | undefined> | Promise<Response> =>
    route.isWatchRequest(request)
      ? route.upgrade(request, server)
      : app.handle(
          new Request(request, { signal: AbortSignal.any([request.signal, stopping.signal]) }),
        );

  const server = Bun.serve<WatchSocketData>({
    hostname: '127.0.0.1',
    port: 0,
    fetch: answerRequest,
    websocket: route.websocket,
  });

  return {
    // A forced stop resets an open live stream, and a client that closes the stream after that
    // rejects with ECONNRESET. So each stream ends first. A graceful stop would wait on the watch
    // sockets, which only the forced stop closes.
    stop: async () => {
      stopping.abort();

      try {
        await waitFor(() => {
          invariant(server.pendingRequests === 0, 'a request is still open');
        });
      } finally {
        await server.stop(true);
      }
    },
    url: `http://127.0.0.1:${server.port}`,
    setMemory: (store) => {
      memory.store = store;
    },
    setPrompts: (found) => {
      prompts.found = found;
    },
  };
}
