import { describeError } from '../act/describe-error.ts';
import { CONNECTED } from '../authoring/connected.ts';
import type { UseLimit } from '../authoring/is-use-allowed.ts';
import type { ReadTransaction, Store, SubjectRef } from '../core-tier/types.ts';
import type {
  Actor,
  AnyFeature,
  Clock,
  Host,
  HostPlan,
  OperationMap,
  RunningService,
  UntypedCapability,
  WiredRead,
} from '../types.ts';
import type { KitBindingDeps } from './bind-kits.ts';
import { buildWorkerLoops } from './build-worker-loops.ts';
import { collectCauseTypes } from './collect-cause-types.ts';
import { createCapability } from './create-capability.ts';
import type { OpenedKernel } from './open-kernel.ts';
import { readFailing } from './read-failing.ts';
import { buildScrubLoop } from './scrub/build-scrub-loop.ts';
import type { Scrubber } from './scrub/create-scrubber.ts';
import { runScrub } from './scrub/run-scrub.ts';
import { startWorkerLoops } from './start-worker-loops.ts';
import type { WorkerFailure, WorkerFence } from './start-worker-loops.ts';
import { typeCapability } from './type-capability.ts';
import type { StopReport } from './types.ts';
import type { StoreGate } from './workers/create-store-gate.ts';
import { createWorkerFence } from './workers/create-worker-fence.ts';
import { writeWorkerFailure } from './workers/write-worker-failure.ts';

// A running service under its key, which is its owner's name.
export interface NamedService {
  readonly name: string;
  readonly running: RunningService;
}

export interface HostParts {
  readonly plan: HostPlan<readonly AnyFeature[]>;
  readonly opened: OpenedKernel;
  readonly releases: readonly (() => void)[];

  // The plan's services as they started, each stopped beside the workers.
  readonly services: readonly NamedService[];
  readonly controller: AbortController;
  readonly onWorkerFailure: (failure: WorkerFailure) => void;
  readonly workers: 'running' | 'manual';
  readonly stopTimeoutMs: number;
  readonly scrubber: Scrubber;

  // Each declared role's actor, as the installation stores it.
  readonly actors: ReadonlyMap<string, Actor>;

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

  // A capability for work that names its operations as plain text.
  readonly capability: (
    actorID: string,
    reach: readonly string[],
    cause: readonly SubjectRef[],
    onlyUses?: readonly UseLimit[],
  ) => UntypedCapability;
}

// The host, with nothing running until begin: a capability only for an installed actor, and one
// stop that halts the workers and sends, releases each feature's ports, scrubs and closes the store.
export function createHost<Ops extends OperationMap>(parts: HostParts): CreatedHost<Ops> {
  const context = parts.opened.context;
  const areas = parts.opened.parts;
  const plan = parts.plan;

  const actorIDs = new Set([...parts.actors.values()].map((actor) => actor.id));

  const causeTypes = collectCauseTypes(plan);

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

  const recordFailure = async (failure: WorkerFailure): Promise<void> => {
    // Work abandoned at stop fails after the host is gone; the stop report already names it.
    if (fence.isClosed()) {
      return;
    }

    const earlier = context.failing.get(failure.worker);

    context.failing.set(failure.worker, {
      worker: failure.worker,
      times: (earlier?.times ?? 0) + 1,
      sinceMs: earlier?.sinceMs ?? plan.clock.now(),
      reason: plan.scrubText?.(failure.reason) ?? failure.reason,
    });

    await writeWorkerFailure(context, failure).catch(() => {});

    parts.onWorkerFailure(failure);
  };

  const loopsDeps = {
    clock: plan.clock,
    fence,
    wakes: parts.opened.wakes,
    onFailure: recordFailure,
    onSuccess: (worker: string) => {
      context.failing.delete(worker);
    },
  };

  const running = { workers: startWorkerLoops([], loopsDeps) };

  const grant = (
    actor: Parameters<Host<Ops>['capability']>[0],
    reach: readonly string[],
    cause: Parameters<Host<Ops>['capability']>[2],
    onlyUses: readonly UseLimit[] = [],
  ) => {
    if (!actorIDs.has(actor.id)) {
      throw new Error(`the actor ${actor.id} is not installed in this host`);
    }

    return createCapability(
      { actions: parts.opened.actions, context, env: parts.opened.env, causeTypes },
      {
        actor,
        reach,
        cause: cause?.cause ?? [],
        onlyUses,
        inspection: cause?.inspection === true,
        transport: cause?.transport ?? null,
      },
    );
  };

  let stopping: Promise<StopReport> | null = null;

  // Each step runs even when one before it failed. The workers take up to twice the stop timeout,
  // and the sends and prepares, stopped beside them, at most once.
  const runStop = async (): Promise<StopReport> => {
    const deadlineMs = plan.clock.now() + 2 * parts.stopTimeoutMs;

    parts.controller.abort();

    const [workers, sends, prepares] = await Promise.all([
      running.workers.stop(parts.stopTimeoutMs),
      stopSendsWithin(() => areas().sends.stop(), parts.stopTimeoutMs, plan.clock),
      context.prepares.waitUntilEnded(parts.stopTimeoutMs, plan.clock),
    ]);

    // After the workers, so a service's own worker never runs on what its stop closed.
    const services = await stopServices(parts.services, parts.stopTimeoutMs);

    const abandoned = [...workers.abandoned, ...prepares];

    parts.gate.close();

    for (const release of parts.releases) {
      release();
    }

    const finish = async (): Promise<StopReport> => ({
      abandoned,
      errors: [...sends.errors, ...services, ...(await closeStore(plan.store, fence))],
    });

    const finishing = finish();
    const remainingMs = Math.max(deadlineMs - plan.clock.now(), 0);

    const finished = await settleWithin(finishing, remainingMs, plan.clock);

    if (finished !== null) {
      return finished;
    }

    stopping = finishing;

    return { abandoned, errors: [...sends.errors, ...services, HELD_STORE_ERROR] };
  };

  const host: Host<Ops> = {
    readHeadSeq: () => context.read((ktx) => context.log.readHeadSeq(ktx.tx)),
    shortIDs: {
      readShortID: (subject, wired) =>
        readShortIDsIn(parts, wired, (tx) => context.log.readShortID(tx, subject)),
      resolve: (shortID, wired) =>
        readShortIDsIn(parts, wired, async (tx) => {
          const subject = await context.log.resolveShortID(tx, shortID);

          if (subject === null) {
            return null;
          }

          const erased = await context.log.readIsErased(tx, subject);

          return erased ? null : subject;
        }),
    },
    effects: () => new Map(context.operations.values().map((entry) => [entry.name, entry.effects])),
    capability: (actor, reach, options) => typeCapability(grant(actor, reach, options)),
    capabilityAllExcept: (actor, exclude, options) => {
      const excluded = new Set<string>(exclude);

      return typeCapability(
        grant(
          actor,
          [
            ...context.operations
              .values()
              .flatMap((entry) => (entry.isConnected ? [] : [entry.name])),
            ...(plan.connected === undefined ? [] : [CONNECTED]),
          ].filter((name) => !excluded.has(name)),
          options,
        ),
      );
    },
    writePorts: (work) => context.write((ktx) => work(ktx.wired)),
    readPorts: (work) => context.read((ktx) => work(parts.opened.env.wired.wireRead(ktx.tx))),
    actors: parts.actors,
    readHealth: async () => {
      await context.read((ktx) => context.log.readHeadSeq(ktx.tx));

      return { failing: readFailing(context) };
    },
    stop: () => {
      stopping ??= runStop();

      return stopping;
    },
  };

  return {
    host,
    capability: (actorID, reach, cause, onlyUses) => {
      const actor = [...parts.actors.values()].find((candidate) => candidate.id === actorID);

      if (actor === undefined) {
        throw new Error(`the actor ${actorID} is not installed in this host`);
      }

      return grant(actor, reach, { cause }, onlyUses);
    },
    begin: () => {
      if (parts.sends === 'running') {
        areas().sends.start();
      }

      running.workers = startWorkerLoops(loops, loopsDeps);
    },
  };
}

interface StoppedSends {
  readonly settled: boolean;
  readonly errors: readonly string[];
}

async function stopSendsWithin(
  stopSends: () => Promise<void>,
  timeoutMs: number,
  clock: Clock,
): Promise<StoppedSends> {
  const state: { settled: boolean; errors: string[] } = { settled: false, errors: [] };

  const stopped = (async () => {
    try {
      await stopSends();
    } catch (error) {
      state.errors.push(`sends: ${describeError(error)}`);
    }

    state.settled = true;
  })();

  const timer = new AbortController();

  await Promise.race([stopped, clock.sleep(timeoutMs, timer.signal)]);

  timer.abort();

  // Stopping a sends loop with nothing running ends a few promise steps later; let them run first.
  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  return state.settled
    ? { settled: true, errors: state.errors }
    : { settled: false, errors: ['sends: a send attempt outlived the stop timeout'] };
}

// Each service's own stop, which keeps to the timeout itself. A throw lands in the report.
async function stopServices(
  services: readonly NamedService[],
  timeoutMs: number,
): Promise<string[]> {
  const reports = await Promise.all(
    services.map(async (service) => {
      try {
        const failed = await service.running.stop?.(timeoutMs);

        return failed ?? [];
      } catch (error) {
        return [`service ${service.name}: ${describeError(error)}`];
      }
    }),
  );

  return reports.flat();
}

// Waits until no abandoned work holds the store, then scrubs and closes it.
async function closeStore(store: Store, fence: WorkerFence): Promise<string[]> {
  await fence.waitUntilFree();

  const errors: string[] = [];

  const scrubbed = await runScrub(store);

  if (scrubbed !== null) {
    errors.push(`scrub: ${scrubbed}`);
  }

  try {
    await store.close();
  } catch (error) {
    errors.push(`close: ${describeError(error)}`);
  }

  return errors;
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

// A short-ID read runs in its own read transaction, or inside the caller's when it passes its handle.
function readShortIDsIn<T>(
  parts: HostParts,
  wired: WiredRead | undefined,
  read: (tx: ReadTransaction) => Promise<T>,
): Promise<T> {
  const context = parts.opened.context;

  if (wired === undefined) {
    return context.read((ktx) => read(ktx.tx));
  }

  return read(parts.opened.env.wired.readRead(wired));
}
