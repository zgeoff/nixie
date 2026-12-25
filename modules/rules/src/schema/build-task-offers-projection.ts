import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { TASK_OFFERED_KIND, TASK_OFFER_CLOSED_KIND } from '../grant/constants.ts';
import { parseTaskOfferedClear } from './parse-task-offered-clear.ts';
import type { RulesTables } from './rules-tables.ts';

// Holds only the offers that are due. It reads only the envelope, so a forget changes nothing.
export function buildTaskOffersProjection(): Projection<RulesTables> {
  return {
    name: 'rule-task-offers',
    version: 1,
    kinds: [TASK_OFFERED_KIND, TASK_OFFER_CLOSED_KIND],
    reset: async (db) => {
      await db.deleteFrom('rules_task_offers').execute();
    },
    apply: writeRow,
    forget: async () => {},
  };
}

type ProjectionDB = Parameters<Projection<RulesTables>['forget']>[0];

async function writeRow(db: ProjectionDB, event: EventEnvelope): Promise<void> {
  if (event.kind === TASK_OFFER_CLOSED_KIND) {
    await db.deleteFrom('rules_task_offers').where('offer_id', '=', event.subject.id).execute();

    return;
  }

  const clear = parseTaskOfferedClear(event.clear);

  await db
    .insertInto('rules_task_offers')
    .values({ offer_id: event.subject.id, task_type: clear.taskType, task_id: clear.taskID })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}
