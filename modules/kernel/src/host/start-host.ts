import { buildOwnedProjections, openEventLog } from '@heynixie/events';
import type { CopyMark } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import type { ActionsEnv } from '../act/types.ts';
import type { EventLog, Store } from '../core-tier/types.ts';
import { readIsAllHeld } from '../holds/read-holds.ts';
import { installationKey } from '../installation/installation-key.ts';
import type { OpenedInstallation } from '../installation/open-installation.ts';
import { resolveInstallation } from '../installation/resolve-installation.ts';
import type {
  InstallationRequest,
  ResolvedInstallation,
} from '../installation/resolve-installation.ts';
import { runAnswerSweep } from '../kernel-ops/answer/run-answer-sweep.ts';
import { KERNEL_OPERATION_NAMES } from '../kernel-ops/build-kernel-operations.ts';
import { KERNEL_OWNER, KERNEL_PROJECTIONS } from '../schema/kernel-owner.ts';
import type {
  AnyFeature,
  HostPlan,
  HostSetUp,
  ImportedActor,
  InstalledUse,
  OperationsOf,
  Service,
  StartMode,
  StartResult,
} from '../types.ts';
import { addUseProjections } from './add-use-projections.ts';
import { bindKits, bindUses, buildPortScope } from './bind-kits.ts';
import { buildFeatureReadTx } from './build-feature-read-tx.ts';
import { buildFeatureWriteTx } from './build-feature-write-tx.ts';
import { pickCoreSubjectsIssue } from './collect-cause-types.ts';
import { collectFeatures } from './collect-features.ts';
import { collectServices } from './collect-services.ts';
import { createHost } from './create-host.ts';
import type { CreatedHost, NamedService } from './create-host.ts';
import type { InstalledSource } from './create-installed-operations.ts';
import { createWiredRegistry } from './create-wired-registry.ts';
import { findRowsIssue } from './find-rows-issue.ts';
import { buildFeatureOwners, listOwnerSchemas } from './list-owner-schemas.ts';
import { openKernel } from './open-kernel.ts';
import type { OpenedKernel } from './open-kernel.ts';
import { createScrubber } from './scrub/create-scrubber.ts';
import type { WorkerFailure } from './start-worker-loops.ts';
import { createStoreGate } from './workers/create-store-gate.ts';

export interface StartOptions {
  // How long stop waits on the plan's clock for a running worker's work before it abandons it.
  readonly stopTimeoutMs?: number;

  // start by default. install creates the installation on an empty store, and conversion starts a
  // staged import with no worker, no send and no operation that declares one.
  readonly mode?: StartMode;

  // Runs before an upgrade changes a store that holds anything, such as to copy it, because nothing
  // undoes a migration. A throw refuses the start and leaves the store as it was.
  readonly beforeUpgrade?: () => Promise<void>;

  // Actors to keep with these IDs: written for a role with no row yet, refused for a role whose
  // stored ID differs.
  readonly importedActors?: readonly ImportedActor[];
}

const DEFAULT_STOP_TIMEOUT_MS = 5000;
const DEFAULT_POLICY_TIMEOUT_MS = 5000;

type Refusal = Extract<StartResult<never>, { kind: 'refused' }>;

// Checks every feature, migrates, opens the event log, rebuilds what is stale, then binds each
// feature's ports and starts its workers. A refusal closes the store and changes nothing past the step
// that refused.
export function startHost<
  const Features extends readonly AnyFeature[],
  const Services extends readonly Service[] = readonly [],
>(
  installation: OpenedInstallation<string>,
  setUp: HostSetUp<Features, Services>,
): Promise<StartResult<OperationsOf<Features, Services>>> {
  const { roles, mode, beforeUpgrade, ...platform } = installation[installationKey];
  const { outbox, stopTimeoutMs, ...parts } = setUp;

  return startHostPlan<Features, Services>(
    {
      ...platform,
      ...parts,
      actors: roles,
      outbox: { get: () => outbox },
      coreSubjects: [],
      bind: () => {},
    },
    { mode, beforeUpgrade, ...(stopTimeoutMs === undefined ? {} : { stopTimeoutMs }) },
  );
}

// The same from a plan that opens the installation itself, and is bound to the host before any worker
// runs.
export async function startHostPlan<
  const Features extends readonly AnyFeature[],
  const Services extends readonly Service[] = readonly [],
>(
  plan: HostPlan<Features, Services>,
  options: StartOptions = {},
): Promise<StartResult<OperationsOf<Features, Services>>> {
  const started = await startKernelHost(plan, { ...options, workers: 'running' });

  return started.result;
}

export interface KernelHostStart<
  Features extends readonly AnyFeature[],
  Services extends readonly Service[] = readonly [],
> {
  readonly result: StartResult<OperationsOf<Features, Services>>;

  // The kernel's own parts, which the test kit opens feature transactions through.
  readonly opened: OpenedKernel | null;
  readonly services: readonly NamedService[];
}

export interface KernelStartOptions extends StartOptions {
  // Gets each worker's work that failed; the worker keeps running.
  readonly onWorkerFailure?: (failure: WorkerFailure) => void;

  // The test kit starts no worker loop, and runs each worker's work when a test asks.
  readonly workers: 'running' | 'manual';
}

export async function startKernelHost<
  const Features extends readonly AnyFeature[],
  const Services extends readonly Service[] = readonly [],
>(
  plan: HostPlan<Features, Services>,
  options: KernelStartOptions,
): Promise<KernelHostStart<Features, Services>> {
  const mode = options.mode ?? 'start';
  const services = collectServices(plan.services ?? [], plan.features);

  if (services.kind === 'refused') {
    await plan.store.close();

    return {
      result: { kind: 'refused', reason: 'service', detail: services.issue },
      opened: null,
      services: [],
    };
  }

  // Each service's owner joins the features, so it migrates, projects, binds and runs its workers
  // as a feature does. The plan's own features keep their order after the owners.
  const installed: HostPlan<readonly AnyFeature[]> = {
    ...plan,
    features: addUseProjections(plan.services ?? [], services),
    bind: () => {},
  };

  const points =
    options.beforeUpgrade === undefined ? {} : { beforeUpgrade: options.beforeUpgrade };

  const refusal = await openStoreClosingOnThrow(installed, points, {
    step: mode,
    declared: plan.actors,
    imported: options.importedActors ?? [],
    nowMs: plan.clock.now(),
    ids: plan.ids,
  });

  if (refusal.kind === 'refused') {
    await plan.store.close();

    return { result: refusal, opened: null, services: [] };
  }

  const cleanup: StartCleanup = { stop: () => plan.store.close() };

  try {
    return await runStart(installed, options, refusal, {
      cleanup,
      uses: services.uses,
      bind: plan.bind,
    });
  } catch (error) {
    await cleanup.stop().catch(() => {});

    throw error;
  }
}

async function openStoreClosingOnThrow(
  plan: HostPlan<readonly AnyFeature[]>,
  points: OpenPoints,
  request: InstallationRequest,
): ReturnType<typeof openStore> {
  try {
    return await openStore(plan, points, request);
  } catch (error) {
    await plan.store.close().catch(() => {});

    throw error;
  }
}

// What undoes the start so far: closing the store, then also releasing the kits, then stopping the
// host once it exists.
interface StartCleanup {
  stop: () => Promise<unknown>;
}

// Opens the kernel, binds each kit and the plan, runs the start sweeps, then starts the workers, so
// no feature hook runs before bind.
interface StartServices<
  Features extends readonly AnyFeature[],
  Services extends readonly Service[],
> {
  readonly bind: HostPlan<Features, Services>['bind'];
  readonly cleanup: StartCleanup;
  readonly uses: ReadonlyMap<string, readonly InstalledUse[]>;
}

async function runStart<
  const Features extends readonly AnyFeature[],
  const Services extends readonly Service[],
>(
  plan: HostPlan<readonly AnyFeature[]>,
  options: KernelStartOptions,
  refusal: OpenedStore,
  services: StartServices<Features, Services>,
): Promise<KernelHostStart<Features, Services>> {
  const cleanup = services.cleanup;
  const uses = services.uses;
  const conversion = options.mode === 'conversion';

  // A scrub a reader blocks stays pending, and the host retries it on the clock.
  const scrubber = createScrubber(plan.store);

  await scrubber.scrub();

  const gate = createStoreGate({ ...plan.store, scrub: scrubber.scrub });

  const controller = new AbortController();

  const wired = createWiredRegistry();

  const opened = openKernel({
    store: gate.store,
    log: refusal.log,
    keyRing: plan.keyRing,
    clock: plan.clock,
    ids: plan.ids,
    policy: plan.policy,
    policyTimeoutMs: plan.policyTimeoutMs ?? DEFAULT_POLICY_TIMEOUT_MS,
    scrubText: plan.scrubText ?? ((text) => text),
    outbox: plan.outbox,
    operations: conversion ? collectSendFree(refusal.operations) : refusal.operations,
    sources: conversion ? [] : refusal.sources,
    inputChecks: (plan.services ?? []).flatMap((service) => service.checkInput ?? []),
    owners: refusal.owners,
    shortIDPrefixes: refusal.shortIDPrefixes,
    wired,
    signal: controller.signal,
  });

  const bindingDeps = {
    env: opened.env,
    log: opened.context.log,
    ids: plan.ids,
    clock: plan.clock,
  };

  const releases = bindKits(plan.features, bindingDeps);

  cleanup.stop = async () => {
    for (const release of releases) {
      release();
    }

    await plan.store.close();
  };

  releases.push(...bindUses(plan.features, plan.services ?? [], bindingDeps));

  // Each service starts once, after every use is bound and before any worker runs.
  const host: { created: CreatedHost<OperationsOf<Features, Services>> | null } = { created: null };

  const running = (plan.services ?? []).map((service) => ({
    name: service.key,
    running: service.start(uses.get(service.key) ?? [], {
      read: (work) =>
        opened.context.store.withReadTransaction((tx) =>
          work(buildFeatureReadTx(tx, buildPortScope(service.key, bindingDeps))),
        ),
      write: (work) =>
        opened.context.store.withWriteTransaction((tx) =>
          work(buildFeatureWriteTx(tx, buildPortScope(service.key, bindingDeps))),
        ),
      clock: plan.clock,
      capability: (actorID, reach, cause, onlyUses) => {
        invariant(host.created !== null, 'a service made a capability before the host started');

        return host.created.capability(actorID, reach, cause, onlyUses);
      },
    }),
  }));

  const created = createHost<OperationsOf<Features, Services>>({
    plan,
    opened,
    releases,
    services: running,
    controller,
    onWorkerFailure: options.onWorkerFailure ?? (() => {}),
    stopTimeoutMs: options.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS,
    workers: conversion ? 'manual' : options.workers,
    scrubber,
    actors: refusal.installation.actors,
    sends: conversion ? 'held' : 'running',
    gate,
  });

  host.created = created;
  cleanup.stop = created.host.stop;

  services.bind(created.host);

  // Before any sweep or worker: what was about to go out may have gone since the copy was taken.
  if (refusal.copy !== null) {
    const copy = refusal.copy;

    await opened.context.write((ktx) => opened.parts().sends.writeRestored(ktx, copy));
    await plan.store.removeCopyMark();
  }

  opened.context.allHeld.isHeld = await opened.context.read(readIsAllHeld);

  // The start sweep probes sends, which a conversion never reaches out for.
  if (!conversion) {
    await opened.parts().sends.sweep();
  }

  await runAnswerSweep(opened.kit);

  created.begin();

  return { result: { kind: 'started', host: created.host }, opened, services: running };
}

type CollectedOperations = Extract<
  ReturnType<typeof collectFeatures>,
  { kind: 'collected' }
>['operations'];

// Leaves out every operation that declares a send, so neither a new act nor a resumed approval can
// queue one.
function collectSendFree(operations: CollectedOperations): CollectedOperations {
  return new Map([...operations].filter(([, entry]) => entry.operation.send === undefined));
}

interface OpenedStore extends LoggedStore {
  readonly operations: CollectedOperations;
  readonly sources: readonly InstalledSource[];
  readonly shortIDPrefixes: ReadonlyMap<string, string>;
}

async function openStore(
  plan: HostPlan<readonly AnyFeature[]>,
  points: OpenPoints,
  request: InstallationRequest,
): Promise<OpenedStore | Refusal> {
  if (typeof plan.policy !== 'function') {
    return { kind: 'refused', reason: 'installation', detail: 'start needs a policy' };
  }

  const collected = collectFeatures(plan.features);

  if (collected.kind === 'refused') {
    return { kind: 'refused', reason: 'installation', detail: collected.issue };
  }

  const coreIssue = pickCoreSubjectsIssue(plan.features, plan.coreSubjects);

  if (coreIssue !== null) {
    return { kind: 'refused', reason: 'core-subjects', detail: coreIssue };
  }

  const rowsIssue = findRowsIssue(plan.capabilities?.rows, [
    ...collected.operations.keys(),
    ...collected.sources.map((entry) => entry.row),
    ...KERNEL_OPERATION_NAMES,
  ]);

  if (rowsIssue !== null) {
    return { kind: 'refused', reason: 'capabilities', detail: rowsIssue };
  }

  const logged = await openLoggedStore(plan, request, points);

  if (logged.kind === 'refused') {
    return logged;
  }

  return {
    ...logged,
    operations: collected.operations,
    sources: collected.sources,
    shortIDPrefixes: collected.shortIDPrefixes,
  };
}

export interface LoggedStore {
  readonly kind: 'opened';
  readonly log: EventLog;
  readonly owners: ActionsEnv['owners'];
  readonly installation: ResolvedInstallation;

  // Set when the store is an old copy that nothing has started on yet.
  readonly copy: CopyMark | null;
}

export interface OpenPoints {
  // Runs on a store with migrations to run, before any of them.
  readonly beforeUpgrade?: () => Promise<void>;

  // Test-only: runs after the migrations commit and before the installation's transaction.
  readonly afterMigrations?: () => Promise<void>;
}

// Migrates, opens the log, then checks and writes the installation, binds the key on a new store,
// and rebuilds the projections, in one transaction. Staging an import opens the store this way too.
export async function openLoggedStore(
  plan: Pick<HostPlan<readonly AnyFeature[]>, 'store' | 'keyRing' | 'clock' | 'ids' | 'features'>,
  request: InstallationRequest,
  points: OpenPoints,
): Promise<LoggedStore | Refusal> {
  const owners = buildFeatureOwners(plan.features);
  const schemas = listOwnerSchemas(plan.features);

  if (points.beforeUpgrade !== undefined && (await plan.store.readPendingMigrations(schemas)) > 0) {
    await points.beforeUpgrade();
  }

  const migrated = await plan.store.runMigrations(schemas, plan.clock.now());

  if (migrated.kind === 'refused') {
    return {
      kind: 'refused',
      reason: 'migrate',
      detail: `${migrated.owner} ${migrated.reason}: ${migrated.detail}`,
    };
  }

  const log = openEventLog({
    keyRing: plan.keyRing,
    ids: { uuid: () => plan.ids.uuid() },
    projections: [
      buildOwnedProjections(KERNEL_OWNER, KERNEL_PROJECTIONS),
      ...plan.features.map((feature) =>
        buildOwnedProjections(readOwner(owners, feature.name), feature.projections),
      ),
    ],
    inMemory: plan.features.flatMap((feature) => feature.inMemory),
  });

  await points.afterMigrations?.();

  const copy = request.step === 'start' ? await plan.store.readCopyMark() : null;

  const ready = await readyLog(plan.store, log, request, copy);

  if (ready.kind === 'refused') {
    return ready;
  }

  return { kind: 'opened', log, owners, installation: ready, copy };
}

function readOwner<T>(owners: ReadonlyMap<string, T>, name: string): T {
  const owner = owners.get(name);

  if (owner === undefined) {
    throw new Error(`the feature ${name} has no owner`);
  }

  return owner;
}

// Refuses a key the log was not made with, then checks the installation before anything else
// writes (it binds the key only on an empty store it installs), rebuilds stale projections and
// replays the in-memory ones, all in one transaction.
async function readyLog(
  store: Store,
  log: EventLog,
  request: InstallationRequest,
  copy: CopyMark | null,
): Promise<ResolvedInstallation | Refusal> {
  try {
    return await store.withWriteTransaction(async (tx) => {
      const check = await log.checkKeyRing(tx);

      if (check.kind === 'mismatched') {
        throw new StartRefusedError('key', 'the root key is not the one this log was made with');
      }

      const installation = await resolveInstallation(tx, log, request, check.kind === 'matched');

      if (installation.kind === 'refused') {
        throw new StartRefusedError(installation.reason, installation.detail);
      }

      // What was forgotten after the copy was taken has no key left, so it is forgotten here too.
      if (copy !== null) {
        await log.eraseKeyless(tx, { actorID: 'kernel', atMs: request.nowMs });
      }

      const synced = await log.syncProjections(tx);

      if (synced.kind !== 'synced') {
        throw new StartRefusedError('projection', describeSync(synced));
      }

      const replayed = await log.replayInMemory(tx);

      if (replayed.kind === 'failed') {
        throw new StartRefusedError(
          'projection',
          `${replayed.name} failed on ${replayed.eventID}: ${replayed.detail}`,
        );
      }

      return installation;
    });
  } catch (error) {
    if (error instanceof StartRefusedError) {
      return { kind: 'refused', reason: error.reason, detail: error.message };
    }

    throw error;
  }
}

function describeSync(
  synced: Exclude<Awaited<ReturnType<EventLog['syncProjections']>>, { kind: 'synced' }>,
): string {
  if (synced.kind === 'duplicate-projection') {
    return `two projections are named ${synced.owner}.${synced.name}`;
  }

  return `${synced.owner}.${synced.name} failed on ${synced.eventID ?? 'no event'}: ${synced.detail}`;
}

// Rolls back start's transaction and carries the refusal out of it.
class StartRefusedError extends Error {
  readonly reason: Refusal['reason'];

  constructor(reason: Refusal['reason'], detail: string) {
    super(detail);

    this.name = 'StartRefusedError';
    this.reason = reason;
  }
}
