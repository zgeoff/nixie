import type { Migration } from '@heynixie/kernel';

// Each subject whose card is due and not open yet. The count beside a subject's rule says how many
// blocks the card added to it, so an undo takes back all of them.
export function buildGrantOffersMigration(): Migration {
  return {
    name: 'create-rule-grant-offers',
    up: async (db) => {
      await db.schema
        .createTable('rules_grant_offers')
        .addColumn('offer_id', 'text', (column) => column.primaryKey())
        .addColumn('subject_type', 'text', (column) => column.notNull())
        .addColumn('subject_id', 'text', (column) => column.notNull())
        .addColumn('cause', 'text', (column) => column.notNull())
        .execute();

      await db.schema
        .createIndex('rules_grant_offers_subject')
        .on('rules_grant_offers')
        .column('subject_id')
        .execute();

      await db.schema
        .alterTable('rules_task_rules')
        .addColumn('blocks', 'integer', (column) => column.notNull().defaultTo(0))
        .execute();
    },
  };
}
