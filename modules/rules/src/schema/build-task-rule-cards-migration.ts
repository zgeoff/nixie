import type { Migration } from '@heynixie/kernel';

// Keeps the card's action beside each rule that a yes to it changed, so an undo of one card leaves what
// another wrote for the same task. The projection's new version fills the column.
export function buildTaskRuleCardsMigration(): Migration {
  return {
    name: 'add-rule-task-rule-cards',
    up: async (db) => {
      await db.schema
        .alterTable('rules_task_rules')
        .addColumn('action_id', 'text', (column) => column.notNull().defaultTo(''))
        .execute();
    },
  };
}
