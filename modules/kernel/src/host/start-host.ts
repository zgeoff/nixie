import { buildOwnedProjections, openEventLog } from '@heynixie/events';
import type { CopyMark } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import type { ActionsEnv } from '../act/types.ts';
import type { EventLog, Store } from '../core-tier/types.ts';
import { readIsAllHeld } from '../holds/read-holds.ts';
import { installationKey } from '../installation/installation-key.ts';
import type { HeldInstallation } from '../installation/installation-key.ts';
import type { OpenedInstallation } from '../installation/open-installation.ts';
import { resolveInstallation } from '../installation/resolve-installation.ts';
import type {
  InstallationRequest,
  ResolvedInstallation,
} from '../installation/resolve-installation.ts';
import { runAnswerSweep } from '../kernel-ops/answer/run-answer-sweep.ts';
import { KERNEL_OWNER, KERNEL_PROJECTIONS } from '../schema/kernel-owner.ts';
import type {
  AnyFeature,
  HostPlan,
  InstalledUse,
  KernelPlan,
  OperationsOf,
  Service,
  ServiceContext,
  StartResult,
} from '../types.ts';
import { addUseProjections } from './add-use-projections.ts';
import { bindKits, bindUses, buildPortScope } from './bind-kits.ts';
import type { KitBindingDeps } from './bind-kits.ts';
import { buildFeatureReadTx } from './build-feature-read-tx.ts';
import { buildFeatureWriteTx } from './build-feature-write-tx.ts';
import { buildShortIDs } from './build-short-ids.ts';
import { collectCauseTypes } from './collect-cause-types.ts';
import { RESERVED_NAMES, collectFeatures } from './collect-features.ts';
import { collectServices } from './collect-services.ts';
import { buildListing } from './create-capability.ts';
import { createHost } from './create-host.ts';
import type { CreatedHost, NamedService } from './create-host.ts';
import { createWiredRegistry } from './create-wired-registry.ts';
import { describeSync } from './describe-sync.ts';
import { findCapabilitiesIssue } from './find-capabilities-issue.ts';
import { findWakeTypeIssue } from './find-wake-type-issue.ts';
import { buildFeatureOwners, listOwnerSchemas } from './list-owner-schemas.ts';
import { openKernel } from './open-kernel.ts';
import type { OpenedKernel } from './open-kernel.ts';
import { runUpgradeEnd } from './run-upgrade-end.ts';
import { createScrubber } from './scrub/create-scrubber.ts';
import type { WorkerFailure } from './start-worker-loops.ts';
import { stopServices } from './stop-services.ts';
import { waitForServices } from './wait-for-services.ts';
import { createStoreGate } from './workers/create-store-gate.ts';

export interface StartOptions {
  // Gets each worker's work that failed; the worker keeps running.
  readonly onWorkerFailure?: (failure: WorkerFailure) => void;

  // How long stop waits on the clock for a running worker's work before it abandons it.
  readonly stopTimeoutMs?: number;
}

const DEFAULT_STOP_TIMEOUT_MS = 5000;

type Refusal = Extract<StartResult<never>, { kind: 'refused' }>;

// Takes the opened installation's store over, and ends an upgrade only once the host is whole. A
// refusal closes the store and changes nothing past the step that refused, and stop closes it too.
export async function startHost<
  const Features extends readonly AnyFeature[],
  const Services extends readonly Service[] = readonly [],
>(
  installation: OpenedInstallation,
  plan: HostPlan<Features, Services>,
  options: StartOptions = {},
): Promise<StartResult<OperationsOf<Features, Services>>> {
  const started = await startKernelHost(toKernelPlan(installation, plan), {
    ...options,
    step: 'start',
    workers: 'running',
    upgrade: installation[installationKey],
  });

  return started.result;
}

// The plan with the parts the installation holds.
export function toKernelPlan<
  const Features extends readonly AnyFeature[],
  const Services extends readonly Service[],
>(
  installation: OpenedInstallation,
  plan: HostPlan<Features, Services>,
): KernelPlan<Features, Services> {
  const held = installation[installationKey];

  return {
    ...plan,
    store: held.store,
    keyRing: held.keyRing,
    clock: held.clock,
    ids: held.ids,
    actors: held.roles,
  };
}

export interface KernelHostStart<
  Features extends readonly AnyFeature[],
  Services extends readonly Service[] = readonly [],
> {
  readonly result: StartResult<OperationsOf<Features, Services>>;

  // The kernel's own parts, which the test kit opens feature transactions through.
  readonly opened: OpenedKernel | null;
  readonly services: readonly NamedService[];

  // The log as it opened, before the host watches it for wakes, which an import writes old events
  // through. null when the start was refused.
  readonly log: EventLog | null;
}

export interface KernelStartOptions extends StartOptions {
  // start opens an active installation. conversion opens a staged one for its imports, with no
  // worker, no send and no operation that declares one.
  readonly step: 'start' | 'conversion';

  // The test kit starts no worker loop, and runs each worker's work when a test asks.
  readonly workers: 'running' | 'manual';

  // Copies the store before a feature's migration, and ends the upgrade once the host is whole.
  readonly upgrade?: Pick<HeldInstallation, 'beforeUpgrade' | 'endUpgrade'>;
}

export async function startKernelHost<
  const Features extends readonly AnyFeature[],
  const Services extends readonly Service[] = readonly [],
>(
  plan: KernelPlan<Features, Services>,
  options: KernelStartOptions,
): Promise<KernelHostStart<Features, Services>> {
  const services = plan.services ?? [];
  const collected = collectServices(services, plan.features);

  if (collected.kind === 'refused') {
    await plan.store.close();

    return {
      result: { kind: 'refused', reason: 'installation', detail: collected.issue },
      opened: null,
      services: [],
      log: null,
    };
  }

  // Each service's owner joins the features, so it migrates, projects, binds and runs its workers as
  // a feature does. The plan's own features keep their order after the owners.
  const installed = { ...plan, features: addUseProjections(services, collected) };

  const points =
    options.upgrade === undefined ? {} : { beforeUpgrade: options.upgrade.beforeUpgrade };

  const refusal = await openStoreClosingOnThrow(
    installed,
    {
      step: options.step,
      declared: plan.actors,
      imported: [],
      nowMs: plan.clock.now(),
      ids: plan.ids,
    },
    points,
  );

  if (refusal.kind === 'refused') {
    await plan.store.close();

    return { result: refusal, opened: null, services: [], log: null };
  }

  const cleanup: StartCleanup = { stop: () => plan.store.close() };

  try {
    return await runStart(installed, options, refusal, { cleanup, services, uses: collected.uses });
  } catch (error) {
    await cleanup.stop().catch(() => {});

    throw error;
  }
}

async function openStoreClosingOnThrow(
  plan: KernelPlan<readonly AnyFeature[]>,
  request: InstallationRequest,
  points: OpenPoints,
): ReturnType<typeof openStore> {
  try {
    return await openStore(plan, request, points);
  } catch (error) {
    await plan.store.close().catch(() => {});

    throw error;
  }
}

// What undoes the start so far: closing the store, then also releasing the kits, then also stopping
// each service started, then stopping the host once it exists.
interface StartCleanup {
  stop: () => Promise<unknown>;
}

// The plan with each service's owner among its features.
type InstalledPlan<
  Features extends readonly AnyFeature[],
  Services extends readonly Service[],
> = Omit<KernelPlan<Features, Services>, 'features'> & { readonly features: readonly AnyFeature[] };

interface StartServices {
  readonly cleanup: StartCleanup;
  readonly services: readonly Service[];
  readonly uses: ReadonlyMap<string, readonly InstalledUse[]>;
}

// Opens the kernel, binds each kit and each use, starts each service, waits until every service is
// ready, runs the start sweeps, then starts the workers, so no worker runs before the host is whole.
async function runStart<
  const Features extends readonly AnyFeature[],
  const Services extends readonly Service[],
>(
  plan: InstalledPlan<Features, Services>,
  options: KernelStartOptions,
  refusal: OpenedStore,
  start: StartServices,
): Promise<KernelHostStart<Features, Services>> {
  const cleanup = start.cleanup;
  const conversion = options.step === 'conversion';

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
    policyTimeoutMs: plan.policyTimeoutMs,
    resultsKeptMs: plan.resultsKeptMs ?? null,
    scrubText: plan.scrubText,
    outbox: plan.outbox,
    readFileFacts: plan.readFileFacts ?? null,
    operations: conversion ? collectSendFree(refusal.operations) : refusal.operations,
    inputChecks: start.services.flatMap((service) =>
      service.checkInput === undefined ? [] : [{ service: service.key, check: service.checkInput }],
    ),

    // A conversion reaches nothing outside, so it takes no brought feature, which could send.
    bringers: conversion ? [] : plan.features.filter((feature) => feature.features !== null),
    taken: new Set([...plan.features.map((feature) => feature.name), ...RESERVED_NAMES]),
    owners: refusal.owners,
    shortIDPrefixes: refusal.shortIDPrefixes,
    wired,
    signal: controller.signal,
  });

  const bindingDeps: KitBindingDeps = {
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

  releases.push(...bindUses(plan.features, start.services, bindingDeps));

  const host: { created: CreatedHost<OperationsOf<Features, Services>> | null } = { created: null };
  const shortIDs = buildShortIDs(opened);

  // A service reads and writes as its owner.
  const buildContext = (owner: string): ServiceContext => ({
    read: (work) =>
      opened.context.store.withReadTransaction((tx) =>
        work(buildFeatureReadTx(tx, buildPortScope(owner, bindingDeps))),
      ),
    write: (work) =>
      opened.context.store.withWriteTransaction((tx) =>
        work(buildFeatureWriteTx(tx, buildPortScope(owner, bindingDeps))),
      ),
    clock: plan.clock,
    shortIDs,
    findOperation: (name) => {
      const entry = opened.context.operations.get(name);

      return entry === undefined ? null : buildListing(entry);
    },
    capability: (actorID, reach, cause, onlyUses) => {
      invariant(host.created !== null, () => `the ${owner} service made a capability in its start`);

      return host.created.capability(actorID, reach, cause, onlyUses);
    },
  });

  const running: NamedService[] = [];
  const stopTimeoutMs = options.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS;
  const releaseAndClose = cleanup.stop;

  // A throw from a later start, or before the host exists, still stops each service already started.
  cleanup.stop = async () => {
    await stopServices(running, stopTimeoutMs);
    await releaseAndClose();
  };

  // Each service starts once, after every use is bound and before any worker runs.
  for (const service of start.services) {
    running.push({
      name: service.key,
      running: service.start(start.uses.get(service.key) ?? [], buildContext(service.key)),
    });
  }

  // A service names its workers only as it starts, so their wakes are checked here.
  const wakeIssue = findWakeTypeIssue(
    running.map((service) => ({ name: service.name, workers: service.running.workers ?? [] })),
    collectCauseTypes(plan.features),
  );

  if (wakeIssue !== null) {
    await cleanup.stop();

    return {
      result: { kind: 'refused', reason: 'installation', detail: wakeIssue },
      opened: null,
      services: [],
      log: null,
    };
  }

  const created = createHost<OperationsOf<Features, Services>>({
    plan,
    opened,
    releases,
    services: running,
    controller,
    onWorkerFailure: options.onWorkerFailure ?? (() => {}),
    stopTimeoutMs,
    workers: conversion ? 'manual' : options.workers,
    scrubber,
    actors: refusal.installation.actors,
    sends: conversion ? 'held' : 'running',
    gate,
  });

  host.created = created;
  cleanup.stop = created.host.stop;

  // Before any sweep settles a result, so nothing acts or is kept before a service can do its part,
  // such as cut the secrets it loads.
  await waitForServices(running, plan.clock, options.onWorkerFailure ?? (() => {}));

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

  // Every whole start ends the upgrade, even one that migrated nothing, and before any worker
  // commits, so no forget lands in a copy that still holds keys, a killed upgrade's copy too.
  await runUpgradeEnd(options.upgrade, options.onWorkerFailure ?? (() => {}));

  created.begin();

  return {
    result: { kind: 'started', host: created.host },
    opened,
    services: running,
    log: refusal.log,
  };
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
  readonly shortIDPrefixes: ReadonlyMap<string, string>;
}

async function openStore(
  plan: KernelPlan<readonly AnyFeature[]>,
  request: InstallationRequest,
  points: OpenPoints,
): Promise<OpenedStore | Refusal> {
  if (typeof plan.policy !== 'function') {
    return { kind: 'refused', reason: 'installation', detail: 'start needs a policy' };
  }

  const collected = collectFeatures(plan.features);

  if (collected.kind === 'refused') {
    return { kind: 'refused', reason: 'installation', detail: collected.issue };
  }

  // Before the store opens, so a refused start changes nothing.
  const capabilitiesIssue = findCapabilitiesIssue(plan.capabilities, plan.features);

  if (capabilitiesIssue !== null) {
    return { kind: 'refused', reason: 'capabilities', detail: capabilitiesIssue };
  }

  const wakeIssue = findWakeTypeIssue(plan.features, collectCauseTypes(plan.features));

  if (wakeIssue !== null) {
    return { kind: 'refused', reason: 'installation', detail: wakeIssue };
  }

  const logged = await openLoggedStore(plan, request, points);

  if (logged.kind === 'refused') {
    return logged;
  }

  return {
    ...logged,
    operations: collected.operations,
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
  plan: Pick<KernelPlan<readonly AnyFeature[]>, 'store' | 'keyRing' | 'clock' | 'ids' | 'features'>,
  request: InstallationRequest,
  points: OpenPoints,
): Promise<LoggedStore | Refusal> {
  const owners = buildFeatureOwners(plan.features);
  const schemas = listOwnerSchemas(plan.features);

  if (points.beforeUpgrade !== undefined) {
    const ledger = await plan.store.readMigrations(schemas);

    if (ledger.pending > 0) {
      await points.beforeUpgrade();
    }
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

// Rolls back start's transaction and carries the refusal out of it.
class StartRefusedError extends Error {
  readonly reason: Refusal['reason'];

  constructor(reason: Refusal['reason'], detail: string) {
    super(detail);

    this.name = 'StartRefusedError';
    this.reason = reason;
  }
}
