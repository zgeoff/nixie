import type { EventEnvelope, Projection } from '@heynixie/kernel';
import { TASK_RULE_WRITTEN_KIND } from '../grant/constants.ts';
import { parseTaskRuleClear } from './parse-task-rule-clear.ts';
import type { RulesTables } from './rules-tables.ts';

// Reads only the envelope, so a forget leaves what the end of the grant takes back.
export function buildTaskRulesProjection(): Projection<RulesTables> {
  return {
    name: 'rule-task-rules',
    version: 7,
    kinds: [TASK_RULE_WRITTEN_KIND],
    reset: async (db) => {
      await db.deleteFrom('rules_task_rules').execute();
    },
    apply: insertRow,
    forget: (db, event, isReplaying) =>
      isReplaying === true ? insertRow(db, event) : Promise.resolve(),
  };
}

type ProjectionDB = Parameters<Projection<RulesTables>['forget']>[0];

async function insertRow(db: ProjectionDB, event: EventEnvelope): Promise<void> {
  const clear = parseTaskRuleClear(event.clear);

  // A trim of what a card wrote takes the place of what it wrote before, and
  // leaves the marks of the versions that only took something out.
  if (clear.change !== 'taken-out') {
    await db
      .deleteFrom('rules_task_rules')
      .where('item_id', '=', event.subject.id)
      .where('action_id', '=', clear.actionID)
      .where('event_id', '!=', event.eventID)
      .where('change', '!=', 'taken-out')
      .execute();
  }

  if (clear.change === 'excepted' && clear.blocks === 0 && !clear.leavesSome) {
    return;
  }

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
      leaves_some: clear.leavesSome ? 1 : 0,
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
}
