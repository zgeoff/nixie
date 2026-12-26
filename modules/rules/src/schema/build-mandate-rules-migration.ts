import type { Migration } from '@heynixie/kernel';

// Each rule a mandate wrote, by the action that proposed the mandate, with the version it wrote.
export function buildMandateRulesMigration(): Migration {
  return {
    name: 'create-rule-mandate-rules',
    up: async (db) => {
      await db.schema
        .createTable('rules_mandate_rules')
        .addColumn('item_id', 'text', (column) => column.primaryKey())
        .addColumn('action_id', 'text', (column) => column.notNull())
        .addColumn('version', 'integer', (column) => column.notNull())
        .addColumn('expires_at_ms', 'integer', (column) => column.notNull())
        .execute();

      await db.schema
        .createIndex('rules_mandate_rules_action')
        .on('rules_mandate_rules')
        .column('action_id')
        .execute();
    },
  };
}
