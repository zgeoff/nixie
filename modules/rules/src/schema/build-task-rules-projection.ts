import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { TASK_RULE_WRITTEN_KIND } from '../grant/constants.ts';
import { parseTaskRuleClear } from './parse-task-rule-clear.ts';
import type { RulesTables } from './rules-tables.ts';

// Reads only the envelope, so a forget leaves what the end of the task takes back.
export function buildTaskRulesProjection(): Projection<RulesTables> {
  return {
    name: 'rule-task-rules',
    version: 4,
    kinds: [TASK_RULE_WRITTEN_KIND],
    reset: async (db) => {
      await db.deleteFrom('rules_task_rules').execute();
    },
    apply: insertRow,
    forget: insertRow,
  };
}

type ProjectionDB = Parameters<Projection<RulesTables>['forget']>[0];

async function insertRow(db: ProjectionDB, event: EventEnvelope): Promise<void> {
  const clear = parseTaskRuleClear(event.clear);

  await db
    .insertInto('rules_task_rules')
    .values({
      event_id: event.eventID,
      item_id: event.subject.id,
      task_type: clear.taskType,
      task_id: clear.taskID,
      action_id: clear.actionID,
      change: clear.change,
      version: clear.version,
      blocks: clear.blocks,
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}
