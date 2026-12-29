import type { Migration } from '@heynixie/kernel';

export const DEFAULT_MIGRATION: Migration = {
  name: 'create-agent-default',
  up: async (db) => {
    await db.schema
      .createTable('agents_default')
      .addColumn('slot', 'integer', (column) => column.primaryKey())
      .addColumn('agent_id', 'text', (column) => column.notNull())
      .execute();
  },
};
