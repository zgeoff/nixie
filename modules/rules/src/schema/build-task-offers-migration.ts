import type { Migration } from '@heynixie/kernel';

// Each task whose card is due and not open yet. The count beside a task's rule says how many blocks the
// card added to it, so an undo takes back all of them.
export function buildTaskOffersMigration(): Migration {
  return {
    name: 'create-rule-task-offers',
    up: async (db) => {
      await db.schema
        .createTable('rules_task_offers')
        .addColumn('offer_id', 'text', (column) => column.primaryKey())
        .addColumn('task_type', 'text', (column) => column.notNull())
        .addColumn('task_id', 'text', (column) => column.notNull())
        .execute();

      await db.schema
        .createIndex('rules_task_offers_task')
        .on('rules_task_offers')
        .column('task_id')
        .execute();

      await db.schema
        .alterTable('rules_task_rules')
        .addColumn('blocks', 'integer', (column) => column.notNull().defaultTo(0))
        .execute();
    },
  };
}
