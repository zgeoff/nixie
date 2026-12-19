import { onTestFinished } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import type { Store } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import type { TestStore } from '@heynixie/storage/test-utils';
import { allowAll } from '../authoring/allow-all.ts';
import type { PayloadRead } from '../core-tier/types.ts';
import { buildPortScope } from '../host/bind-kits.ts';
import { buildFeatureReadTx } from '../host/build-feature-read-tx.ts';
import { buildFeatureWriteTx } from '../host/build-feature-write-tx.ts';
import { buildWorkerLoops } from '../host/build-worker-loops.ts';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import { startKernelHost } from '../host/start-host.ts';
import type { LeftOut } from '../kernel-parts.ts';
import { closeQuestion } from '../questions/close-question.ts';
import type {
  Actor,
  AnyFeature,
  Capability,
  CapabilityOptions,
  Feature,
  Host,
  HostPlan,
  IDSource,
  LateNotice,
  OperationMap,
  OperationsOf,
  Outbox,
  Policy,
  ReadTx,
  Scope,
  WithdrawnBy,
  WriteTx,
} from '../types.ts';
import { createTestIDs } from './create-test-ids.ts';
import { manualClock } from './manual-clock.ts';
import type { ManualClock } from './manual-clock.ts';

// An actor whose role is its ID, unless the test names another role.
interface TestActor extends Actor {
  readonly role?: string;
}

export interface TestHostOptions<Features extends readonly AnyFeature[]> {
  readonly features: Features;
  readonly policy?: Policy;
  readonly actors?: readonly TestActor[];
  readonly startMs?: number;

  // Receives each late notice; by default the test outbox records it and delivers.
  readonly outbox?: Outbox;

  // The core-tier subject types the plan lists, such as agent.thread; none by default.
  readonly coreSubjects?: HostPlan<readonly AnyFeature[]>['coreSubjects'];

  // Draws every ID, on this host and each restart; createTestIDs by default.
  readonly ids?: IDSource;

  // running starts the worker loops on the manual clock, for a test of when a worker runs. manual,
  // the default, starts none.
  readonly workers?: 'running' | 'manual';
}

interface ActionPayloads {
  readonly started: PayloadRead;
  readonly settled: PayloadRead | null;
}

export interface TestHost<Ops extends OperationMap> {
  readonly host: Host<Ops>;
  readonly clock: ManualClock;
  readonly store: TestStore;

  // Each late notice the outbox took, in order; the test outbox always delivers.
  readonly notices: readonly LateNotice[];
  readonly capability: (
    reach?: readonly (keyof Ops & string)[],
    options?: CapabilityOptions,
  ) => Capability<Ops>;
  readonly write: <S extends Scope, T>(
    feature: Feature<S>,
    work: (tx: WriteTx<S>) => Promise<T>,
  ) => Promise<T>;

  // Does one round of a worker's work, such as kernel.due or garden.water, at the clock's time, and
  // returns the next due time the work gave, or null when it gave none.
  readonly runWorker: (name: string) => Promise<number | null>;

  // Stops this host and starts another over the same store, clock and ID source; pass fresh
  // feature instances to start from nothing held in memory.
  readonly restart: (features?: readonly AnyFeature[]) => Promise<TestHost<Ops>>;

  // What the bringers bring now that nixie can't take, each with the reason.
  readonly listLeftOut: () => readonly LeftOut[];

  // The payloads of an action's started and settled records, as the log keeps them.
  readonly readActionPayloads: (actionID: string) => Promise<ActionPayloads>;

  // The payload of each event of one kind, in log order, as the log keeps it.
  readonly readKindPayloads: (kind: string) => Promise<readonly PayloadRead[]>;

  // Withdraws one open question as the kernel closes it, for a withdrawal no operation can reach.
  readonly withdrawQuestion: (questionID: string, by: WithdrawnBy) => Promise<void>;
  readonly read: <S extends Scope, T>(
    feature: Feature<S>,
    work: (tx: ReadTx<S>) => Promise<T>,
  ) => Promise<T>;
}

// Starts the features on the real kernel over a test's own in-memory store. No worker loop runs
// unless the test asks for them, so a test does each worker's work with runWorker. The test's end
// stops the host and closes the store.
export async function startTestHost<const Features extends readonly AnyFeature[]>(
  options: TestHostOptions<Features>,
): Promise<TestHost<OperationsOf<Features>>> {
  const stops: (() => Promise<void>)[] = [];

  // Registered before the store's own close, so the host stops its workers before the store closes.
  onTestFinished(async () => {
    for (const stop of stops) {
      await stop();
    }
  });

  const store = await createTestStore(listOwnerSchemas(options.features));

  return startOnStore(options, 'install', {
    store,
    clock: manualClock(options.startMs ?? 0),
    ids: options.ids ?? createTestIDs(),
    notices: [],
    stops,
  });
}

interface SharedParts {
  readonly store: TestStore;
  readonly clock: ManualClock;
  readonly ids: IDSource;
  readonly notices: LateNotice[];
  readonly stops: (() => Promise<void>)[];
}

const OWNER: TestActor = { id: 'owner', label: 'Owner' };
const TEST_ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 1);

// Each test actor's ID doubles as its role unless it names one, and is kept through importedActors, so a test's actors
// stay the same on every run and every restart.
async function startOnStore<const Features extends readonly AnyFeature[]>(
  options: TestHostOptions<Features>,
  mode: 'install' | 'start',
  shared: SharedParts,
): Promise<TestHost<OperationsOf<Features>>> {
  const actors = options.actors ?? [OWNER];
  const store = shared.store;

  // A restart keeps the store open, as a process restart keeps the database file. From the moment a
  // restart begins, this host's handle refuses every write, as a dead process writes nothing more.
  const handle = { restarted: false };

  const hostStore: Store = {
    ...store,
    withWriteTransaction: (work) =>
      handle.restarted
        ? Promise.reject(new Error('this host has restarted, so its store handle refuses writes'))
        : store.withWriteTransaction(work),
    close: () => Promise.resolve(),
  };

  const plan: HostPlan<readonly AnyFeature[]> = {
    store: hostStore,
    keyRing: openLocalKeyRing(TEST_ROOT_KEY),
    clock: shared.clock,
    ids: shared.ids,
    features: options.features,
    policy: options.policy ?? allowAll,
    policyTimeoutMs: 5000,
    actors: actors.map((actor) => ({ role: actor.role ?? actor.id, label: actor.label })),
    outbox: {
      get: () => (wired, notice) => {
        shared.notices.push(notice);

        return options.outbox === undefined
          ? Promise.resolve({ kind: 'delivered' })
          : options.outbox(wired, notice);
      },
    },
    coreSubjects: options.coreSubjects ?? [],
    bind: () => {},
  };

  const started = await startKernelHost(plan, {
    workers: options.workers ?? 'manual',
    mode,
    importedActors: actors.map((actor) => ({
      role: actor.role ?? actor.id,
      id: actor.id,
      label: actor.label,
    })),
  });

  if (started.result.kind === 'refused' || started.opened === null) {
    throw new Error(`the test host did not start: ${JSON.stringify(started.result)}`);
  }

  const host = started.result.host;
  const opened = started.opened;

  // A test that leaves work abandoned or a step failed fails here, past its own assertions.
  shared.stops.push(async () => {
    const report = await host.stop();

    if (report.abandoned.length > 0 || report.errors.length > 0) {
      throw new Error(`the test host stopped uncleanly: ${JSON.stringify(report)}`);
    }
  });

  const deps = { env: opened.env, log: opened.context.log, ids: shared.ids, clock: shared.clock };
  const [actor = OWNER] = actors;
  const loops = buildWorkerLoops(plan, opened, deps);

  return {
    host,
    clock: shared.clock,
    store,
    notices: shared.notices,
    capability: (reach, capabilityOptions) =>
      reach === undefined
        ? host.capabilityAllExcept(actor, [], capabilityOptions)
        : host.capability(actor, reach, capabilityOptions),
    write: (feature, work) =>
      store.withWriteTransaction((tx) =>
        work(buildFeatureWriteTx(tx, buildPortScope(feature.name, deps))),
      ),
    read: (feature, work) =>
      store.withReadTransaction((tx) =>
        work(buildFeatureReadTx(tx, buildPortScope(feature.name, deps))),
      ),
    listLeftOut: () => opened.context.operations.listLeftOut(),
    readActionPayloads: (actionID) =>
      opened.context.read(async (ktx) => {
        const row = await ktx.db
          .selectFrom('kernel_actions')
          .select(['started_event_id', 'settled_event_id'])
          .where('action_id', '=', actionID)
          .executeTakeFirstOrThrow();

        const log = opened.context.log;

        const startedPayload = await log.readPayload(ktx.tx, row.started_event_id);

        const settledPayload =
          row.settled_event_id === null
            ? null
            : await log.readPayload(ktx.tx, row.settled_event_id);

        return { started: startedPayload, settled: settledPayload };
      }),
    readKindPayloads: (kind) =>
      opened.context.read(async (ktx) => {
        const log = opened.context.log;

        const envelopes = await log.read(ktx.tx, { limit: 1000 });

        const payloads: PayloadRead[] = [];

        for (const envelope of envelopes.filter((candidate) => candidate.kind === kind)) {
          const payload = await log.readPayload(ktx.tx, envelope.eventID);

          payloads.push(payload);
        }

        return payloads;
      }),
    withdrawQuestion: (questionID, by) =>
      opened.context.write(async (ktx) => {
        const row = await ktx.db
          .selectFrom('kernel_questions')
          .selectAll()
          .where('question_id', '=', questionID)
          .where('state', '=', 'open')
          .executeTakeFirstOrThrow();

        await closeQuestion(ktx, opened.parts, row, { kind: 'withdrawn', by });
      }),
    runWorker: async (name) => {
      const loop = loops.find((candidate) => candidate.name === name);

      if (loop === undefined) {
        throw new Error(`no worker is named ${name}; workers are named <feature>.<worker>`);
      }

      const ended = await loop.work(shared.clock.now(), new AbortController().signal);

      return ended?.nextAtMs ?? null;
    },
    restart: async (features) => {
      handle.restarted = true;

      await host.stop();

      return startOnStore({ ...options, features: features ?? options.features }, 'start', shared);
    },
  };
}
