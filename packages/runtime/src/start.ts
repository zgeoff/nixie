import type { Feature, Life, Server } from '@heynixie/core';
import { host } from '@heynixie/core';
import { assemblePlan } from './assemble-plan.ts';
import type { Plan, PlannedApp, Resource, Worker } from './types.ts';

// Starts a plan under a host. Assembly and every worker's grant are checked before anything
// opens. Then the store opens, the other resources open in plan order, and the workers attach.
// A stop closes the workers first and the store last.
export function start<L extends Feature>(planned: Plan<L>): Server<PlannedApp<L>> {
  return host(async (life) => {
    const app = assemblePlan(planned, life.run);

    for (const worker of planned.workers) {
      checkGrant(app, worker);
    }

    await openResource(life, planned.store);

    for (const resource of planned.resources) {
      await openResource(life, resource);
    }

    for (const worker of planned.workers) {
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

// throws when the grant names an operation the app lacks, so startup fails before the first call
function checkGrant(app: PlannedApp<Feature>, worker: Worker): void {
  app.forActor({ id: `grant-check-${worker.name}`, role: 'worker' }, worker.grant);
}

async function openResource(life: Life, resource: Resource): Promise<void> {
  await life.take(async (signal) => {
    await resource.open?.(signal);

    return resource;
  });
}
