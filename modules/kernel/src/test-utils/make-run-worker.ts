import type { KitBindingDeps } from '../host/bind-kits.ts';
import { buildWorkerLoops } from '../host/build-worker-loops.ts';
import type { NamedService } from '../host/create-host.ts';
import type { OpenedKernel } from '../host/open-kernel.ts';
import type { Feature, HostPlan } from '../types.ts';

interface StartedHost {
  readonly opened: OpenedKernel;
  readonly services: readonly NamedService[];
  readonly deps: KitBindingDeps;
}

// Makes the function that does one round of a worker's work on a host whose loops never started, and
// returns the next due time the work gave, or null when it gave none. A round that worked ends the
// worker's failure, as in a running host.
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
    { services: started.services },
  );

  return async (name) => {
    const loop = loops.find((candidate) => candidate.name === name);

    if (loop === undefined) {
      throw new Error(`no worker is named ${name}; workers are named <feature>.<worker>`);
    }

    const signals = {
      closing: new AbortController().signal,
      signal: new AbortController().signal,
    };

    const ended = await loop.work(started.deps.clock.now(), signals);

    // A round that a hold kept from running leaves the worker's failure as it was.
    if (ended?.isWaiting !== true) {
      started.opened.context.failures.clearWorker(name);
    }

    return ended?.nextAtMs ?? null;
  };
}
