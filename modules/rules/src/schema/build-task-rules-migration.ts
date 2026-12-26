import type { Migration } from '@heynixie/kernel';

// Each rule that a yes to a task's card added or excepted the task from, with the version it wrote.
export function buildTaskRulesMigration(): Migration {
  return {
    name: 'create-rule-task-rules',
    up: async (db) => {
      await db.schema
        .createTable('rules_task_rules')
        .addColumn('event_id', 'text', (column) => column.primaryKey())
        .addColumn('item_id', 'text', (column) => column.notNull())
        .addColumn('task_type', 'text', (column) => column.notNull())
        .addColumn('task_id', 'text', (column) => column.notNull())
        .addColumn('change', 'text', (column) => column.notNull())
        .addColumn('version', 'integer', (column) => column.notNull())
        .execute();

      await db.schema
        .createIndex('rules_task_rules_task')
        .on('rules_task_rules')
        .column('task_id')
        .execute();
    },
  };
}
