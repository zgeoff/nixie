import { onTestFinished } from 'bun:test';
import type { Store } from '@heynixie/storage';
import { createTestStore } from '@heynixie/storage/test-utils';
import type { TestStore } from '@heynixie/storage/test-utils';
import { toSettledResult } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { allowAll } from '../authoring/allow-all.ts';
import type { BroughtReach } from '../authoring/to-brought-reach.ts';
import type { PayloadRead } from '../core-tier/types.ts';
import { kitKey } from '../feature-kit/kit-key.ts';
import type { StoreCopy } from '../holds/write-restored.ts';
import { buildPortScope } from '../host/bind-kits.ts';
import { listOwnerSchemas } from '../host/list-owner-schemas.ts';
import { startKernelHost, toKernelPlan } from '../host/start-host.ts';
import { createInstallation } from '../installation/create-installation.ts';
import { openInstallation } from '../installation/open-installation.ts';
import type { Opening } from '../installation/open-installation.ts';
import { buildFeatureReadTx } from '../transactions/build-feature-read-tx.ts';
import { buildFeatureWriteTx } from '../transactions/build-feature-write-tx.ts';
import type {
  Actor,
  Capability,
  CapabilityOptions,
  Feature,
  Host,
  HostPlan,
  IDSource,
  KernelPorts,
  LateNotice,
  LeftOut,
  OperationMap,
  OperationsOf,
  Outbox,
  PassNetwork,
  Policy,
  ReadFileFacts,
  ReadTx,
  Scope,
  ScrubPayload,
  Service,
  TableFacts,
  WriteTx,
} from '../types.ts';
import { buildTestCapabilities } from './build-test-capabilities.ts';
import { createCrashSwitch } from './create-crash-switch.ts';
import { createStartWait } from './create-start-wait.ts';
import { createTestIDs, withActorIDs } from './create-test-ids.ts';
import { listAllReach } from './list-all-reach.ts';
import { makeLimitedCapability } from './make-limited-capability.ts';
import type { LimitedCapability } from './make-limited-capability.ts';
import { makeRunWorker } from './make-run-worker.ts';
import type { ManualClock } from './manual-clock.ts';
import { openManualClock } from './open-manual-clock.ts';
import { openTestKeyRing } from './open-test-key-ring.ts';
import { readOpenedLog } from './read-opened-log.ts';
import type { OpenedEvent } from './read-opened-log.ts';
import { testKernelContexts } from './test-kernel-contexts.ts';

// An actor whose role is its ID, unless the test names another role.
interface TestActor extends Actor {
  readonly role?: string;
}

export interface TestHostOptions<
  Features extends readonly Feature[],
  Services extends readonly Service[] = readonly Service[],
> {
  readonly features: Features;

  // The services the plan turns on; none by default.
  readonly services?: Services;

  // The capabilities table; by default one that fits the features and services exactly, on each
  // restart too.
  readonly capabilities?: TableFacts;
  readonly policy?: Policy;

  // What becomes of a send that nobody can settle; the user is asked by default.
  readonly whenUnknown?: HostPlan<readonly Feature[]>['whenUnknown'];

  // The way out of the host; by default no work reaches anything.
  readonly network?: PassNetwork;

  // How long each result is kept; until a forget by default.
  readonly resultsKeptMs?: number;

  // Cuts known secrets from each result, outcome and failure reason; nothing by default.
  readonly scrubText?: (text: string) => string;

  // Gets each line; nothing by default.
  readonly log?: HostPlan<readonly Feature[]>['log'];

  // Cuts the host's own secrets from each payload the log keeps; nothing by default.
  readonly scrubPayload?: ScrubPayload;
  readonly actors?: readonly TestActor[];

  readonly authority?: HostPlan<Features, Services>['authority'];
  readonly findGrant?: HostPlan<Features, Services>['findGrant'];
  readonly importActors?: HostPlan<Features, Services>['importActors'];

  // Whether the chain of callers behind work resolves; every one does by default.
  readonly startMs?: number;

  // Receives each late notice; by default the test outbox records it and delivers.
  readonly outbox?: Outbox;

  // Reads the name and type of a file a card shows; by default a card shows no file's name.
  readonly readFileFacts?: ReadFileFacts;

  // Hears each answer to a card the rules raised; nobody does by default.
  readonly upgrade?: NonNullable<HostPlan<readonly Feature[]>['upgrade']>;
  readonly formerOperations?: ReadonlyMap<string, string>;
  readonly onAnswered?: NonNullable<HostPlan<readonly Feature[]>['onAnswered']>;

  // The kernel's own ports, which each restart binds to the host it starts.
  readonly ports?: KernelPorts | undefined;

  // Draws every ID, on this host and each restart; createTestIDs by default.
  readonly ids?: IDSource;

  // running starts the worker loops on the manual clock, for a test of when a worker runs. manual,
  // the default, starts none.
  readonly workers?: 'running' | 'manual';

  // Gets each error a commit hook threw. Without it, such an error fails the test at its end.
  readonly onCommitHookError?: (error: unknown) => void;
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
    reach?: readonly ((keyof Ops & string) | BroughtReach)[],
    options?: CapabilityOptions,
  ) => Capability<Ops>;

  // A capability that may use only the listed things of each type, as a service grants one.
  readonly limitedCapability: LimitedCapability;
  readonly write: <S extends Scope, T>(
    feature: Feature<S>,
    work: (tx: WriteTx<S>) => Promise<T>,
  ) => Promise<T>;

  // Does one round of a worker's work, such as kernel.due or garden.water, at the clock's time, and
  // returns the next due time the work gave, or null when it gave none.
  readonly runWorker: (name: string) => Promise<number | null>;

  // Stops this host and starts another over the same store, clock and ID source; pass fresh
  // features, to start from nothing held in memory, and fresh services, as each use binds to one.
  readonly restart: (
    features?: readonly Feature[],
    services?: readonly Service[],

    // runs between this host's stop and the next one's start
    onStopped?: () => void,
  ) => Promise<TestHost<Ops>>;

  // Leaves at once what a kill leaves, then starts another host as restart does, on features and
  // services built again. A feature may call it inside a write. Never await the crashed host: its
  // calls stay unanswered.
  readonly crash: (
    features?: readonly Feature[],
    services?: readonly Service[],
  ) => Promise<TestHost<Ops>>;

  // Holds the store as a start does on a store restored from the copy, in the kernel's own write.
  readonly writeRestored: (copy: StoreCopy) => Promise<void>;

  // What the bringers bring now that nixie can't take, each with the reason.
  readonly listLeftOut: () => readonly LeftOut[];

  // The payloads of an action's started and settled records, as the log keeps them.
  readonly readActionPayloads: (actionID: string) => Promise<ActionPayloads>;

  // The payload of each event of one kind, in log order, as the log keeps it.
  readonly readKindPayloads: (kind: string) => Promise<readonly PayloadRead[]>;

  // Every event of the log, in log order, with each sealed part opened.
  readonly readOpenedLog: () => Promise<readonly OpenedEvent[]>;
  readonly read: <S extends Scope, T>(
    feature: Feature<S>,
    work: (tx: ReadTx<S>) => Promise<T>,
  ) => Promise<T>;
}

// Use it for what the kernel or one core service does; for what a feature does, use startTestDistribution.
// Starts over an in-memory store, which the test's end closes. No worker loop runs unless the test
// asks, so a test does each worker's work with runWorker.
export async function startTestHost<
  const Features extends readonly Feature[],
  const Services extends readonly Service[] = readonly [],
>(
  options: TestHostOptions<Features, Services>,
): Promise<TestHost<OperationsOf<Features, Services>>> {
  const stops: (() => Promise<void>)[] = [];

  const cleanup = new DisposableStack();

  const clock = cleanup.use(openManualClock(options.startMs ?? 0)).clock;

  // Registered before the store's own close, so the host stops its workers before the store closes.
  onTestFinished(makeStopHosts(stops, cleanup));

  const storeOptions =
    options.onCommitHookError === undefined ? {} : { onCommitHookError: options.onCommitHookError };

  const store = await createTestStore(
    listOwnerSchemas([
      ...(options.services ?? []).flatMap((service) =>
        service.owner === undefined ? [] : [service.owner],
      ),
      ...options.features,
    ]),
    storeOptions,
  );

  return trackStart(stops, () =>
    startOnStore(options, 'create', {
      store,
      clock,
      ids: options.ids ?? createTestIDs(),
      notices: [],
      stops,
      crashed: new Map(),
    }),
  );
}

// Bun 1.5 keeps each onTestFinished callback, and all it can reach, until the process ends. So the
// cleanup empties the list, and is made out here, where it can reach nothing else of its test.
function makeStopHosts(
  stops: (() => Promise<void>)[],
  cleanup: DisposableStack,
): () => Promise<void> {
  return async () => {
    const errors: unknown[] = [];

    try {
      for (const stop of stops) {
        const result = await toSettledResult(stop());

        if (result.status === 'rejected') {
          errors.push(result.reason);
        }
      }
    } finally {
      stops.length = 0;

      cleanup.dispose();
    }

    if (errors.length > 0) {
      throw new AggregateError(errors, 'test host cleanup failed');
    }
  };
}

function trackStart<T>(stops: (() => Promise<void>)[], start: () => Promise<T>): Promise<T> {
  const pending = createStartWait(start);

  stops.push(pending.waitForEnd);

  return pending.started;
}

interface SharedParts {
  readonly store: TestStore;
  readonly clock: ManualClock;
  readonly ids: IDSource;
  readonly notices: LateNotice[];
  readonly stops: (() => Promise<void>)[];

  // What each crashed host still holds, with the refusal a test meets when it reuses it.
  readonly crashed: Map<object, string>;
}

const OWNER: TestActor = { id: 'owner', label: 'Owner' };

async function startOnStore<
  const Features extends readonly Feature[],
  const Services extends readonly Service[],
>(
  options: TestHostOptions<Features, Services>,
  step: 'create' | 'start',
  shared: SharedParts,
): Promise<TestHost<OperationsOf<Features, Services>>> {
  const actors = options.actors ?? [OWNER];

  refuseCrashedParts(options, shared.crashed);

  const crashSwitch = createCrashSwitch(shared.store, shared.clock);
  const store = shared.store;

  // A restart keeps the store open, as a process restart keeps the database file. From the moment a
  // restart begins, this host's handle refuses every write, as a dead process writes nothing more.
  const handle: { ended: 'restarted' | 'crashed' | null } = { ended: null };

  const hostStore: Store = {
    ...store,
    withWriteTransaction: (work) =>
      handle.ended === 'restarted'
        ? Promise.reject(new Error('this host has restarted, so its store handle refuses writes'))
        : store.withWriteTransaction(work),
    close: () => Promise.resolve(),
  };

  const plan: HostPlan<Features, Services> = {
    features: options.features,
    ...(options.services === undefined ? {} : { services: options.services }),
    capabilities: options.capabilities ?? buildTestCapabilities(options.features, options.services),
    policy: options.policy ?? allowAll,
    policyTimeoutMs: 5000,
    authority: options.authority ?? {
      questionAccess: () => 'answer',
      coversContact: (id, _action, work) => id === OWNER.id && work === undefined,
    },
    ...(options.findGrant === undefined ? {} : { findGrant: options.findGrant }),
    ...(options.importActors === undefined ? {} : { importActors: options.importActors }),
    ...(options.network === undefined ? {} : { network: options.network }),
    whenUnknown: options.whenUnknown ?? { read: 'ask', change: 'ask' },
    ...(options.resultsKeptMs === undefined ? {} : { resultsKeptMs: options.resultsKeptMs }),
    scrubText: options.scrubText ?? keepText,
    log: options.log ?? (() => {}),
    scrubPayload: options.scrubPayload ?? ((event) => event.payload),
    outbox: (wired, notice) => {
      shared.notices.push(notice);

      return options.outbox === undefined
        ? Promise.resolve({ kind: 'delivered' })
        : options.outbox(wired, notice);
    },
    ...(options.readFileFacts === undefined ? {} : { readFileFacts: options.readFileFacts }),
    ...(options.upgrade === undefined ? {} : { upgrade: options.upgrade }),
    ...(options.formerOperations === undefined
      ? {}
      : { formerOperations: options.formerOperations }),
    ...(options.onAnswered === undefined ? {} : { onAnswered: options.onAnswered }),
    ...(options.ports === undefined ? {} : { ports: options.ports }),
  };

  const opening: Opening = {
    keyRing: openTestKeyRing(),
    clock: crashSwitch.clock,
    ids: shared.ids,
    roles: Object.fromEntries(actors.map((actor) => [actor.role ?? actor.id, actor.label])),
    rootKeyTexts: [],
  };

  if (step === 'create') {
    const byRole = Object.fromEntries(actors.map((actor) => [actor.role ?? actor.id, actor.id]));

    invariant(Object.keys(byRole).length === actors.length, 'test actors need distinct roles');

    invariant(
      new Set(Object.values(byRole)).size === actors.length,
      'test actors need distinct IDs',
    );

    const created = await createInstallation(hostStore, {
      ...opening,
      ids: withActorIDs(shared.ids, Object.values(byRole)),
      build: () => ({ plan }),
    });

    if (created.kind === 'refused') {
      throw new Error(`the test installation was not created: ${JSON.stringify(created)}`);
    }
  }

  const installation = await openInstallation(hostStore, opening);

  if (installation.kind === 'refused') {
    throw new Error(`the test installation did not open: ${JSON.stringify(installation)}`);
  }

  const started = await startKernelHost(toKernelPlan(installation, plan), {
    step: 'start',
    workers: options.workers ?? 'manual',
  });

  if (started.result.kind === 'refused' || started.opened === null) {
    throw new Error(`the test host did not start: ${JSON.stringify(started.result)}`);
  }

  const host = started.result.host;
  const opened = started.opened;

  // A test that leaves work abandoned or a step failed fails here, past its own assertions.
  shared.stops.push(async () => {
    if (handle.ended === 'crashed') {
      return;
    }

    const report = await host.stop({ graceMs: 0 });

    if (report.abandoned.length > 0 || report.errors.length > 0) {
      throw new Error(`the test host stopped uncleanly: ${JSON.stringify(report)}`);
    }
  });

  const deps = {
    env: opened.env,
    log: opened.context.log,
    ids: shared.ids,
    clock: crashSwitch.clock,
  };

  const [actor = OWNER] = actors;
  const runWorker = makeRunWorker(plan, { opened, services: started.services, deps });

  const startNext = async (
    nextStore: TestStore,
    features?: readonly Feature[],
    services?: readonly Service[],
  ): Promise<TestHost<OperationsOf<Features, Services>>> => {
    const next = await startOnStore(
      {
        ...options,
        get ports() {
          return options.ports;
        },
        features: features ?? options.features,
        ...(services === undefined ? {} : { services }),
      },
      'start',
      { ...shared, store: nextStore },
    );

    return typeRestarted<
      OperationsOf<Features, Services>,
      OperationsOf<readonly Feature[], readonly Service[]>
    >(next);
  };

  const testHost: TestHost<OperationsOf<Features, Services>> = {
    host,
    clock: shared.clock,
    store,
    notices: shared.notices,
    capability: (reach, capabilityOptions) =>
      reach === undefined
        ? host.capability(
            actor,
            listAllReach<OperationsOf<Features, Services>>(plan, []),
            capabilityOptions,
          )
        : host.capability(actor, reach, capabilityOptions),
    limitedCapability: makeLimitedCapability(opened, actor),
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
    readOpenedLog: () => readOpenedLog(opened.context),
    runWorker,
    restart: (features, services, onStopped) =>
      trackStart(shared.stops, async () => {
        if (handle.ended === 'crashed') {
          throw new Error('this host has crashed; restart the host that crash() returned');
        }

        handle.ended = 'restarted';

        await host.stop({ graceMs: 0 });

        onStopped?.();

        return startNext(store, features, services);
      }),
    crash: (features, services) => {
      if (handle.ended !== null) {
        return Promise.reject(
          new Error(`this host has ${handle.ended}; crash the host that started after it`),
        );
      }

      handle.ended = 'crashed';

      const nextStore = crashSwitch.crash();

      for (const [part, refusal] of collectParts(options)) {
        shared.crashed.set(part, refusal);
      }

      return trackStart(shared.stops, () => startNext(nextStore, features, services));
    },
    writeRestored: async (copy) => {
      await opened.context.write((ktx) => opened.parts().sends.writeRestored(ktx, copy));

      for (const service of started.services) {
        await service.running.onRestored?.();
      }
    },
  };

  testKernelContexts.set(testHost, opened.context);

  return testHost;
}

// A restart may start on other features, and a test reads its host by the first host's operations,
// as each feature it passes is a fresh instance of one the first host had.
function typeRestarted<Ops extends OperationMap, From extends OperationMap>(
  restarted: TestHost<From>,
): TestHost<Ops>;

function typeRestarted<From extends OperationMap>(restarted: TestHost<From>): TestHost<From> {
  return restarted;
}

type HostParts = Pick<TestHostOptions<readonly Feature[]>, 'features' | 'services'>;

// A crash releases nothing, so whatever the crashed host held stays bound to it.
function refuseCrashedParts(parts: HostParts, crashed: ReadonlyMap<object, string>): void {
  for (const [part] of collectParts(parts)) {
    const refusal = crashed.get(part);

    if (refusal !== undefined) {
      throw new Error(refusal);
    }
  }
}

// Each object that binds to one running host, with the refusal a test meets when it passes the
// object to the host after a crash.
function collectParts(parts: HostParts): (readonly [object, string])[] {
  const services = parts.services ?? [];

  const owners = services.flatMap((service) =>
    service.owner === undefined ? [] : [service.owner],
  );

  const features = [...owners, ...parts.features];

  return [
    ...services.map(
      (service) => [service, buildRefusal(`${service.key} service`, 'build it')] as const,
    ),
    ...features.map(
      (feature) =>
        [feature[kitKey], buildRefusal(`${feature.name} feature`, 'call defineFeature')] as const,
    ),
    ...features.flatMap((feature) =>
      feature.uses.map(
        (use) =>
          [use, buildRefusal(`${feature.name} feature's ${use.service} use`, 'build it')] as const,
      ),
    ),
  ];
}

function buildRefusal(part: string, remedy: string): string {
  return `the ${part} belongs to a host that crashed; ${remedy} again for the next host, as a new process would`;
}

function keepText(text: string): string {
  return text;
}
