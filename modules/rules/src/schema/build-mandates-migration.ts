import type { Migration } from '@heynixie/kernel';

// Each mandate you approved, by the action that proposed it, with the rules it wrote and its end.
export function buildMandatesMigration(): Migration {
  return {
    name: 'create-rule-mandates',
    up: async (db) => {
      await db.schema
        .createTable('rules_mandates')
        .addColumn('mandate_id', 'text', (column) => column.primaryKey())
        .addColumn('short_id', 'text', (column) => column.notNull().unique())
        .addColumn('action_id', 'text', (column) => column.notNull().unique())
        .addColumn('expires_at_ms', 'integer', (column) => column.notNull())
        .addColumn('rule_ids', 'text', (column) => column.notNull())
        .addColumn('ended', 'text')
        .execute();
    },
  };
}
