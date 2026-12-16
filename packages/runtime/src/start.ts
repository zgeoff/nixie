import type { Life, Server } from '@heynixie/core';
import { host } from '@heynixie/core';
import { assemblePlan } from './assemble-plan.ts';
import type { Leaf, Plan, PlannedApp, Resource } from './types.ts';

// a stopped resource, such as a closed speech line, may not open again
const startedPlans = new WeakSet<Plan>();

// Starts a plan under a host. Assembly and every worker's grant are checked before anything
// opens. Then the store opens, the other resources open in plan order, and the workers attach.
// A stop closes the workers first and the store last. A plan starts once.
export function start<L extends Leaf>(planned: Plan<L>): Server<PlannedApp<L>> {
  return host(async (life) => {
    if (startedPlans.has(planned)) {
      throw new Error('this plan has already started; make a new plan to start again');
    }

    startedPlans.add(planned);

    const app = assemblePlan(planned, life.run);

    // each worker keeps the grant that was checked, even when its own list changes later
    const workers = planned.workers.map((worker) => ({
      attach: worker.attach,
      grant: Object.freeze([...worker.grant]),
    }));

    for (const worker of workers) {
      app.forActor({ id: 'grant-check', role: 'worker' }, worker.grant);
    }

    await openResource(life, planned.store);

    for (const resource of planned.resources) {
      await openResource(life, resource);
    }

    for (const worker of workers) {
      await life.take((signal) =>
        worker.attach(
          { forActor: (actor) => app.forActor(actor, worker.grant), admit: life.run },
          signal,
        ),
      );
    }

    return app;
  });
}

async function openResource(life: Life, resource: Resource): Promise<void> {
  await life.take(async (signal) => {
    await resource.open?.(signal);

    return resource;
  });
}
