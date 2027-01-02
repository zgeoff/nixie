import { toErrorFields } from '@heynixie/logger';
import { describeError } from '../act/describe-error.ts';
import { workScope } from '../act/work-scope.ts';
import type { ActorDirectory } from '../actors/create-actor-directory.ts';
import type { Store } from '../core-tier/types.ts';
import { isCausedBy } from '../questions/decisions/is-caused-by.ts';
import type { GrantCapability, GrantOptions } from '../service/types.ts';
import type {
  Clock,
  Feature,
  Host,
  KernelPlan,
  LogFields,
  OperationMap,
  RunningService,
} from '../types.ts';
import type { KitBindingDeps } from './bind-kits.ts';
import { buildShortIDs } from './build-short-ids.ts';
import { buildWorkerLoops } from './build-worker-loops.ts';
import { collectCauseTypes } from './collect-cause-types.ts';
import { createCapability } from './create-capability.ts';
import type { OpenedKernel } from './open-kernel.ts';
import { buildScrubLoop } from './scrub/build-scrub-loop.ts';
import type { Scrubber } from './scrub/create-scrubber.ts';
import { runScrub } from './scrub/run-scrub.ts';
import { startWorkerLoops } from './start-worker-loops.ts';
import type { WorkerFailure, WorkerFence } from './start-worker-loops.ts';
import { stopServices } from './stop-services.ts';
import { typeCapability } from './type-capability.ts';
import type { StopReport } from './types.ts';
import type { StoreGate } from './workers/create-store-gate.ts';
import { createWorkerFence } from './workers/create-worker-fence.ts';

// A running service under its key, which is its owner's name.
export interface NamedService {
  readonly name: string;
  readonly running: RunningService;
}

export interface HostParts {
  readonly plan: KernelPlan<readonly Feature[]>;
  readonly opened: OpenedKernel;
  readonly releases: readonly (() => void)[];

  // The plan's services as they started, each stopped after the workers.
  readonly services: readonly NamedService[];
  readonly controller: AbortController;
  readonly workers: 'running' | 'manual';
  readonly stopTimeoutMs: number;
  readonly scrubber: Scrubber;

  // The roles' actors and the ones the distribution adds, for each capability the host issues.
  readonly directory: ActorDirectory;

  // held keeps the send worker from starting, so nothing is attempted.
  readonly sends: 'running' | 'held';
  readonly gate: StoreGate;
}

const HELD_STORE_ERROR =
  'close: a transaction still holds the store past the stop timeout, so the store closes once it ends; stop again to wait for that close';

export interface CreatedHost<Ops extends OperationMap> {
  readonly host: Host<Ops>;

  // Starts the send worker and the worker loops; start calls it once the plan is bound and the
  // start sweeps are done, so no feature hook runs before bind.
  readonly begin: () => void;

  // A capability for an installed or added actor by its ID, for work that names its operations as
  // plain text, such as a service's.
  readonly capability: GrantCapability;
}

type StopFailureLog = (fields: LogFields) => void;

interface HostGrantOptions extends GrantOptions {
  readonly marksSecretOutput?: true;
}

// The host, with nothing running until begin: a capability only for an installed or active added
// actor, and one stop that halts the workers and sends, releases each feature's ports, scrubs and
// closes the store.
export function createHost<Ops extends OperationMap>(parts: HostParts): CreatedHost<Ops> {
  const context = parts.opened.context;
  const areas = parts.opened.parts;
  const plan = parts.plan;
  const causeTypes = collectCauseTypes(plan.features);

  const kitDeps: KitBindingDeps = {
    env: parts.opened.env,
    log: context.log,
    ids: plan.ids,
    clock: plan.clock,
  };

  const fence = createWorkerFence();

  const loops =
    parts.workers === 'running'
      ? [
          ...buildWorkerLoops(plan, parts.opened, kitDeps, { fence, services: parts.services }),
          buildScrubLoop(parts.scrubber),
        ]
      : [];

  const loopsDeps = {
    clock: plan.clock,
    fence,
    wakes: parts.opened.wakes,

    // Work abandoned at stop fails after the host is gone; the stop report already names it.
    onFailure: (failure: WorkerFailure) =>
      fence.isClosed() ? Promise.resolve() : context.failures.recordFailure(failure),
    onSuccess: context.failures.clearWorker,
  };

  const running = { workers: startWorkerLoops([], loopsDeps) };

  const grant = (
    actorID: string,
    reach: readonly string[],
    cause: Parameters<Host<Ops>['capability']>[2],
    options: HostGrantOptions = {},
  ) => {
    const grantee = parts.directory.resolve(actorID);
    const work = options.work ?? cause?.work;
    const requester = work?.requesterID;
    const allowed = work === undefined ? reach : context.operationsFor(work.caller);
    const given = [...(cause?.cause ?? [])];

    if (requester !== null && requester !== undefined) {
      parts.directory.resolve(requester);

      const dependency = { type: 'kernel.actor', id: requester };

      if (!isCausedBy(given, dependency)) {
        given.push(dependency);
      }
    }

    // Last, so the subjects a caller gave keep their places. A stop of the lifetime revokes all
    // that the actor does, work already queued too.
    const full =
      grantee.grant === null || isCausedBy(given, grantee.grant)
        ? given
        : [...given, grantee.grant];

    return createCapability(
      { actions: parts.opened.actions, context, env: parts.opened.env, causeTypes },
      {
        actor: grantee.actor,
        ...(work === undefined
          ? {}
          : {
              work: workScope.parse({ ...work, audience: [...new Set(work.audience)].toSorted() }),
            }),
        reach: reach.filter((name) => allowed.includes(name)),
        ...(options.onlyOperations === undefined ? {} : { onlyOperations: options.onlyOperations }),
        cause: full,
        onlyUses: options.onlyUses ?? cause?.onlyUses ?? [],
        run: options.run ?? null,
        inspection: cause?.inspection === true,
        transport: cause?.transport ?? null,
        marksSecretOutput: options.marksSecretOutput === true,
      },
    );
  };

  let stopping: Promise<StopReport> | null = null;

  const logStopFailure: StopFailureLog = (fields) => {
    plan.log('kernel.stop_failed', fields, 'error');
  };

  // Starts nothing new, and resolves once all that is under way has ended, with its signal intact.
  const finishWork = () =>
    Promise.all([running.workers.close(), areas().sends.close(), context.acts.waitUntilIdle()]);

  // Each step runs even when one before it failed. Once the grace is over, the workers take up to
  // twice the stop timeout, and the sends and prepares, stopped beside them, at most once.
  const runStop = async (graceMs: number): Promise<StopReport> => {
    const working = finishWork();
    const isCut = graceMs > 0 && (await settleWithin(working, graceMs, plan.clock)) === null;

    if (isCut) {
      logStopFailure({ step: 'grace', graceMs });
    }

    const grace = isCut
      ? [
          `grace: work under way outlived the ${String(graceMs)} ms a stop allows, so it was aborted`,
        ]
      : [];

    const deadlineMs = plan.clock.now() + 2 * parts.stopTimeoutMs;

    parts.controller.abort();

    const [workers, sends, prepares] = await Promise.all([
      running.workers.stop(parts.stopTimeoutMs),
      stopSendsWithin(() => areas().sends.stop(), parts, logStopFailure),
      context.prepares.waitUntilEnded(parts.stopTimeoutMs, plan.clock),
      settleWithin(context.failures.stop(), parts.stopTimeoutMs, plan.clock),
    ]);

    const abandoned = [...workers.abandoned, ...prepares];

    parts.gate.close();

    // After the workers, so a service's own worker never runs on what its stop closed.
    const services = await stopServices(parts.services, parts.stopTimeoutMs, plan.log);

    for (const release of parts.releases) {
      release();
    }

    const finish = async (): Promise<StopReport> => ({
      abandoned,
      errors: [
        ...grace,
        ...sends,
        ...services,
        ...(await closeStore(plan.store, fence, logStopFailure)),
      ],
    });

    const finishing = finish();
    const remainingMs = Math.max(deadlineMs - plan.clock.now(), 0);

    const finished = await settleWithin(finishing, remainingMs, plan.clock);

    if (finished !== null) {
      return finished;
    }

    stopping = finishing;

    logStopFailure({ step: 'close' });

    return { abandoned, errors: [...grace, ...sends, ...services, HELD_STORE_ERROR] };
  };

  const host: Host<Ops> = {
    readHeadSeq: () => context.read((ktx) => context.log.readHeadSeq(ktx.tx)),
    shortIDs: buildShortIDs(parts.opened),
    effects: () => new Map(context.operations.values().map((entry) => [entry.name, entry.effects])),
    capability: (actor, reach, options) => typeCapability(grant(actor.id, reach, options)),
    writePorts: (work) => context.write((ktx) => work(ktx.wired)),
    readPorts: (work) => context.read((ktx) => work(parts.opened.env.wired.wireRead(ktx.tx))),
    get restoredFrom() {
      return context.restored.copyID;
    },
    stop: (options) => {
      if (stopping !== null) {
        return stopping;
      }

      // Set before the stop begins, because the stop's first abort can run code that stops again.
      const started = Promise.withResolvers<StopReport>();

      stopping = started.promise;

      started.resolve(runStop(options.graceMs));

      return started.promise;
    },
  };

  return {
    host,
    begin: () => {
      if (parts.sends === 'running') {
        context.failures.start(context.write);

        areas().sends.start();
      }

      running.workers = startWorkerLoops(loops, loopsDeps);
    },
    capability: (actorID, reach, cause, options) =>
      grant(actorID, reach, { cause }, { ...options, marksSecretOutput: true }),
  };
}

async function settleWithin<T>(
  work: Promise<T>,
  timeoutMs: number,
  clock: Clock,
): Promise<T | null> {
  const timer = new AbortController();

  const timedOut = async (): Promise<null> => {
    await clock.sleep(timeoutMs, timer.signal);

    return null;
  };

  const settled = await Promise.race([work, timedOut()]);

  timer.abort();

  return settled;
}

async function stopSendsWithin(
  stopSends: () => Promise<void>,
  parts: Pick<HostParts, 'plan' | 'stopTimeoutMs'>,
  logFailure: StopFailureLog,
): Promise<readonly string[]> {
  const state: { settled: boolean; errors: string[] } = { settled: false, errors: [] };

  const stopped = (async () => {
    try {
      await stopSends();
    } catch (error) {
      logFailure({ step: 'sends', ...toErrorFields(error) });

      state.errors.push(`sends: ${describeError(error)}`);
    }

    state.settled = true;
  })();

  const timer = new AbortController();

  await Promise.race([stopped, parts.plan.clock.sleep(parts.stopTimeoutMs, timer.signal)]);

  timer.abort();

  // Stopping a sends loop with nothing running ends a few promise steps later; let them run first.
  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  if (state.settled) {
    return state.errors;
  }

  logFailure({ step: 'sends', timeoutMs: parts.stopTimeoutMs });

  return ['sends: a send attempt outlived the stop timeout'];
}

// Waits until no abandoned work holds the store, then scrubs and closes it.
async function closeStore(
  store: Store,
  fence: WorkerFence,
  logFailure: StopFailureLog,
): Promise<string[]> {
  await fence.waitUntilFree();

  const errors: string[] = [];

  const scrubbed = await runScrub(store);

  if (scrubbed !== null) {
    logFailure({ step: 'scrub', ...toErrorFields(scrubbed.error) });

    errors.push(`scrub: ${describeError(scrubbed.error)}`);
  }

  try {
    await store.close();
  } catch (error) {
    logFailure({ step: 'close', ...toErrorFields(error) });

    errors.push(`close: ${describeError(error)}`);
  }

  return errors;
}
