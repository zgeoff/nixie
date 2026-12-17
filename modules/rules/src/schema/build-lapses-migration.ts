import type { Migration } from '@heynixie/kernel';

// Each version of an ask or deny rule lapses once, so its expiry is recorded as one event.
export function buildLapsesMigration(): Migration {
  return {
    name: 'create-rule-lapses',
    up: async (db) => {
      await db.schema
        .createTable('rules_lapses')
        .addColumn('item_id', 'text', (column) => column.notNull())
        .addColumn('version', 'integer', (column) => column.notNull())
        .addColumn('at_ms', 'integer', (column) => column.notNull())
        .addPrimaryKeyConstraint('rules_lapses_key', ['item_id', 'version'])
        .execute();
    },
  };
}
