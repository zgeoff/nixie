import { nameLog } from '@heynixie/logger';
import invariant from 'tiny-invariant';
import { readRuledContacts } from '../act/read-ruled-contacts.ts';
import type { EventLog } from '../core-tier/types.ts';
import { createFailureRecorder } from '../failures/create-failure-recorder.ts';
import type { FailureRecorder } from '../failures/create-failure-recorder.ts';
import { portsKey } from '../feature-kit/ports-key.ts';
import { readIsAllHeld, readRestoredCopyID } from '../holds/read-holds.ts';
import { installationKey } from '../installation/installation-key.ts';
import type { HeldInstallation } from '../installation/installation-key.ts';
import type { OpenedInstallation } from '../installation/open-installation.ts';
import type { InstallationRequest } from '../installation/resolve-installation.ts';
import { writeNeverForgotten } from '../installation/write-never-forgotten.ts';
import { runAnswerSweep } from '../kernel-ops/answer/run-answer-sweep.ts';
import type { KernelContext } from '../kernel-parts.ts';
import { createClosedNetwork } from '../reach/create-closed-network.ts';
import { openWorkNetwork } from '../reach/open-work-network.ts';
import { readDoneAction } from '../reach/read-done-action.ts';
import { buildFeatureReadTx } from '../transactions/build-feature-read-tx.ts';
import { buildFeatureWriteTx } from '../transactions/build-feature-write-tx.ts';
import { createWiredRegistry } from '../transactions/create-wired-registry.ts';
import type {
  Feature,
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
import { buildInstalled } from './build-installed.ts';
import { buildKernelReads } from './build-kernel-reads.ts';
import { buildListing } from './build-listing.ts';
import { buildShortIDs } from './build-short-ids.ts';
import { collectCauseTypes } from './collect-cause-types.ts';
import { RESERVED_NAMES, collectFeatures } from './collect-features.ts';
import { collectSendFree } from './collect-send-free.ts';
import { collectServices } from './collect-services.ts';
import { collectWorks } from './collect-works.ts';
import { createHost } from './create-host.ts';
import type { CreatedHost, NamedService } from './create-host.ts';
import { findCapabilitiesIssue } from './find-capabilities-issue.ts';
import { findRootKeyIssue } from './find-root-key-issue.ts';
import { findWakeTypeIssue } from './find-wake-type-issue.ts';
import { findWorkIssue } from './find-work-issue.ts';
import { openKernel } from './open-kernel.ts';
import type { OpenedKernel } from './open-kernel.ts';
import { openLoggedStore } from './open-logged-store.ts';
import type { LoggedStore, OpenPoints } from './open-logged-store.ts';
import { runUpgradeEnd } from './run-upgrade-end.ts';
import { createScrubber } from './scrub/create-scrubber.ts';
import { stopServices } from './stop-services.ts';
import { waitForServices } from './wait-for-services.ts';
import { createStoreGate } from './workers/create-store-gate.ts';

export interface StartOptions {
  // How long stop waits on the clock, once its grace is over, for a running worker's work before it
  // abandons it.
  readonly stopTimeoutMs?: number;
}

const DEFAULT_STOP_TIMEOUT_MS = 5000;

type Refusal = Extract<StartResult<never>, { kind: 'refused' }>;

// Takes the opened installation's store over, and ends an upgrade only once the host is whole. A
// refusal closes the store and changes nothing past the step that refused, and stop closes it too.
// Refuses a plan that doesn't scrub the root key.
export async function startHost<
  const Features extends readonly Feature[],
  const Services extends readonly Service[] = readonly [],
>(
  installation: OpenedInstallation,
  plan: HostPlan<Features, Services>,
  options: StartOptions = {},
): Promise<StartResult<OperationsOf<Features, Services>>> {
  const held = installation[installationKey];
  let rootKeyIssue: string | null;

  try {
    rootKeyIssue = findRootKeyIssue(held.rootKeyTexts, plan);
  } catch (error) {
    await held.store.close().catch(() => {});

    throw error;
  }

  if (rootKeyIssue !== null) {
    await held.store.close();

    return { kind: 'refused', reason: 'installation', detail: rootKeyIssue };
  }

  const started = await startKernelHost(toKernelPlan(installation, plan), {
    ...options,
    step: 'start',
    workers: 'running',
    upgrade: held,
  });

  return started.result;
}

// The plan with the parts the installation holds.
export function toKernelPlan<
  const Features extends readonly Feature[],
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
  Features extends readonly Feature[],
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

  // held attempts no send, for a test that must leave a store as it found it; running by default.
  readonly sends?: 'running' | 'held';

  // Copies the store before a feature's migration or a rebuild, and ends the upgrade once the host is whole.
  readonly upgrade?: Pick<HeldInstallation, 'beforeUpgrade' | 'endUpgrade'>;
}

export async function startKernelHost<
  const Features extends readonly Feature[],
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

  // Made before the store opens, because the replay in the opening can already stop an index.
  const failures = createFailureRecorder({
    clock: plan.clock,
    scrubText: plan.scrubText,
    log: plan.log,
  });

  const points = {
    onProjectionStopped: failures.recordStopped,
    onProjectionMarked: failures.recordMarked,
    ...(options.upgrade === undefined ? {} : { beforeUpgrade: options.upgrade.beforeUpgrade }),
  };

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
    collected.rowNames,
  );

  if (refusal.kind === 'refused') {
    await plan.store.close();

    return { result: refusal, opened: null, services: [], log: null };
  }

  const cleanup: StartCleanup = { stop: () => plan.store.close() };

  try {
    return await runStart(installed, options, refusal, {
      cleanup,
      services,
      uses: collected.uses,
      failures,
    });
  } catch (error) {
    await cleanup.stop().catch(() => {});

    throw error;
  }
}

async function openStoreClosingOnThrow(
  plan: KernelPlan<readonly Feature[]>,
  request: InstallationRequest,
  points: OpenPoints,
  rowNames: readonly string[],
): ReturnType<typeof openStore> {
  try {
    return await openStore(plan, request, points, rowNames);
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
type InstalledPlan<Features extends readonly Feature[], Services extends readonly Service[]> = Omit<
  KernelPlan<Features, Services>,
  'features'
> & { readonly features: readonly Feature[] };

interface StartServices {
  readonly cleanup: StartCleanup;
  readonly services: readonly Service[];
  readonly uses: ReadonlyMap<string, readonly InstalledUse[]>;
  readonly failures: FailureRecorder;
}

// Opens the kernel, binds each kit and each use, starts each service, waits until every service is
// ready, runs the start sweeps, then starts the workers, so no worker runs before the host is whole.
async function runStart<
  const Features extends readonly Feature[],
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

  const subjectTypes = collectCauseTypes(plan.features);

  // Each service joins as it starts.
  const running: NamedService[] = [];

  // A read is asked only inside a transaction, which nothing opens before the kernel is.
  const wired = createWiredRegistry(() =>
    buildInstalled(
      opened.context.operations.values(),
      subjectTypes,
      collectWorks(plan.features, running),
    ),
  );

  const opened = openKernel({
    store: gate.store,
    log: refusal.log,
    writeLine: plan.log,
    keyRing: plan.keyRing,
    clock: plan.clock,
    ids: plan.ids,
    policy: plan.policy,
    policyTimeoutMs: plan.policyTimeoutMs,
    network: plan.network ?? null,
    you: plan.you,
    whenUnknown: plan.whenUnknown,
    resultsKeptMs: plan.resultsKeptMs ?? null,
    scrubText: plan.scrubText,
    scrubPayload: plan.scrubPayload,
    failures: start.failures,
    outbox: plan.outbox,
    onAnswered: plan.onAnswered ?? null,
    readFileFacts: plan.readFileFacts ?? null,
    operations: conversion ? collectSendFree(refusal.operations) : refusal.operations,
    inputChecks: start.services.flatMap((service) =>
      service.checkInput === undefined ? [] : [{ service: service.key, check: service.checkInput }],
    ),

    // A conversion reaches nothing outside, so it takes no brought feature, which could send.
    bringers: conversion ? [] : plan.features.filter((feature) => feature.features !== null),
    taken: new Set([...plan.features.map((feature) => feature.name), ...RESERVED_NAMES]),
    installed: new Set([
      ...plan.features.map((feature) => feature.name),
      ...start.services.map((service) => service.key),
    ]),
    owners: refusal.owners,
    shortIDPrefixes: refusal.shortIDPrefixes,
    forgetWidens: refusal.forgetWidens,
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

  if (plan.ports !== undefined) {
    releases.push(plan.ports[portsKey].bind(buildKernelReads(opened)));
  }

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
    newID: () => plan.ids.uuid(),
    log: nameLog(plan.log, owner),
    openNetwork: (asked) => {
      const works = running.find((service) => service.name === owner)?.running.works ?? [];
      const isListed = works.includes(asked.work);

      // It reaches nothing, so it needs no name that a rule could use.
      if (!isListed && asked.reaches.length === 0) {
        return Promise.resolve(createClosedNetwork(opened.context, asked.signal));
      }

      invariant(isListed, () => `the ${owner} service lists ${asked.work} in its works`);

      return openWorkNetwork({ ...opened, write: opened.context.write, sources: [] }, asked);
    },
    readDoneContacts: (asked) =>
      opened.context.read(async (ktx) => {
        const done = await readDoneAction(ktx, opened.context, asked);

        // Nothing goes on from a restored copy until the user lets it, as for work with no action.
        return done === null || opened.context.restored.copyID !== null
          ? null
          : readRuledContacts(ktx, opened.context.log, asked.actionID);
      }),
    shortIDs,
    findOperation: (name) => {
      const entry = opened.context.operations.get(name);

      return entry === undefined ? null : buildListing(entry);
    },
    capability: (actorID, reach, cause, grantOptions) => {
      invariant(host.created !== null, () => `the ${owner} service made a capability in its start`);

      return host.created.capability(actorID, reach, cause, grantOptions);
    },
  });

  const stopTimeoutMs = options.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS;
  const releaseAndClose = cleanup.stop;

  // A throw from a later start, or before the host exists, still stops each service already started.
  cleanup.stop = async () => {
    await stopServices(running, stopTimeoutMs, plan.log);
    await releaseAndClose();
  };

  // Before any service runs, because one that is getting ready may already ask for the network.
  const keptCopyID = await opened.context.read(readRestoredCopyID);

  opened.context.restored.copyID = refusal.copy?.copyID ?? keptCopyID;

  // Each service starts once, after every use is bound and before any worker runs.
  for (const service of start.services) {
    running.push({
      name: service.key,
      running: service.start(start.uses.get(service.key) ?? [], buildContext(service.key)),
    });
  }

  // A service names its workers and its works only as it starts, so they are checked here.
  const startedIssue =
    findWakeTypeIssue(
      running.map((service) => ({ name: service.name, workers: service.running.workers ?? [] })),
      subjectTypes,
    ) ?? findWorkIssue(collectWorks(plan.features, running), opened.context.operations.values());

  if (startedIssue !== null) {
    await cleanup.stop();

    return {
      result: { kind: 'refused', reason: 'installation', detail: startedIssue },
      opened: null,
      services: [],
      log: null,
    };
  }

  // Before anyone can ask for a forget.
  await opened.context.write((ktx) =>
    writeNeverForgotten(ktx, {
      features: new Set(plan.features.map((feature) => feature.name)),
      types: refusal.neverForgotten,
    }),
  );

  const created = createHost<OperationsOf<Features, Services>>({
    plan,
    opened,
    releases,
    services: running,
    controller,
    stopTimeoutMs,
    workers: conversion ? 'manual' : options.workers,
    scrubber,
    actors: refusal.installation.actors,
    sends: conversion ? 'held' : (options.sends ?? 'running'),
    gate,
  });

  host.created = created;
  cleanup.stop = () => created.host.stop({ graceMs: 0 });

  // Before any sweep settles a result, so nothing acts or is kept before a service can do its part,
  // such as cut the secrets it loads.
  await waitForServices(running, plan.clock, plan.log);

  // Before any sweep or worker: what was about to go out may have gone since the copy was taken.
  if (refusal.copy !== null) {
    const copy = refusal.copy;

    await opened.context.write((ktx) => opened.parts().sends.writeRestored(ktx, copy));

    for (const service of running) {
      await service.running.onRestored?.();
    }

    await plan.store.removeCopyMark();
  }

  opened.context.startedAt.seq = await opened.context.read((ktx) =>
    opened.context.log.readHeadSeq(ktx.tx),
  );

  opened.context.allHeld.isHeld = await opened.context.read(readIsAllHeld);

  // The start sweep probes sends, which a conversion never reaches out for.
  if (!conversion) {
    await opened.parts().sends.sweep();
  }

  await runAnswerSweep(opened.kit);

  // Every whole start ends the upgrade, even one that migrated nothing, and before any worker
  // commits, so no forget lands in a copy that still holds keys, a killed upgrade's copy too.
  await runUpgradeEnd(options.upgrade, plan.log);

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

interface OpenedStore extends LoggedStore {
  readonly operations: CollectedOperations;
  readonly shortIDPrefixes: ReadonlyMap<string, string>;
  readonly neverForgotten: ReadonlySet<string>;
  readonly forgetWidens: KernelContext['forgetWidens'];
}

async function openStore(
  plan: KernelPlan<readonly Feature[]>,
  request: InstallationRequest,
  points: OpenPoints,
  rowNames: readonly string[],
): Promise<OpenedStore | Refusal> {
  if (typeof plan.policy !== 'function') {
    return { kind: 'refused', reason: 'installation', detail: 'start needs a policy' };
  }

  const collected = collectFeatures(plan.features);

  if (collected.kind === 'refused') {
    return { kind: 'refused', reason: 'installation', detail: collected.issue };
  }

  // Before the store opens, so a refused start changes nothing.
  const capabilitiesIssue = findCapabilitiesIssue(plan.capabilities, plan.features, rowNames);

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
    neverForgotten: collected.neverForgotten,
    forgetWidens: collected.forgetWidens,
  };
}
