import type { KitBindingDeps } from '../host/bind-kits.ts';
import { buildWorkerLoops } from '../host/build-worker-loops.ts';
import type { NamedService } from '../host/create-host.ts';
import type { OpenedKernel } from '../host/open-kernel.ts';
import { createWorkerFence } from '../host/workers/create-worker-fence.ts';
import type { Feature, HostPlan } from '../types.ts';

interface StartedHost {
  readonly opened: OpenedKernel;
  readonly services: readonly NamedService[];
  readonly deps: KitBindingDeps;
}

// Makes the function that does one round of a worker's work on a host whose loops never started, and
// returns the next due time the work gave, or null when it gave none. As in a running host, a round
// that worked ends the worker's failure.
export function makeRunWorker(
  plan: HostPlan<readonly Feature[]>,
  started: StartedHost,
): (name: string) => Promise<number | null> {
  const owners = (plan.services ?? []).flatMap((service) =>
    service.owner === undefined ? [] : [service.owner],
  );

  const loops = buildWorkerLoops(
    { ...plan, features: [...owners, ...plan.features] },
    started.opened,
    started.deps,
    { fence: createWorkerFence(), services: started.services },
  );

  return async (name) => {
    const loop = loops.find((candidate) => candidate.name === name);

    if (loop === undefined) {
      throw new Error(`no worker is named ${name}; workers are named <feature>.<worker>`);
    }

    const signal = new AbortController().signal;

    const ended = await loop.work(started.deps.clock.now(), { closing: signal, signal });

    // A round that a hold kept from running, or that failed at something, leaves the worker's
    // failure as it was.
    if (
      ended?.isWaiting !== true &&
      ended?.isStillFailing !== true &&
      (ended?.failures ?? []).length === 0
    ) {
      started.opened.context.failures.clearWorker(name);
    }

    return ended?.nextAtMs ?? null;
  };
}
