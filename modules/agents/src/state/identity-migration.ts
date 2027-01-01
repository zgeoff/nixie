import type { Migration } from '@heynixie/kernel';

export const IDENTITY_MIGRATION: Migration = {
  name: 'create-agent-identities',
  up: async (db) => {
    await db.schema
      .createTable('agents_identities')
      .addColumn('agent_id', 'text', (column) => column.primaryKey())
      .addColumn('actor_id', 'text', (column) => column.notNull().unique())
      .addColumn('is_original', 'integer', (column) => column.notNull())
      .addColumn('created_seq', 'integer', (column) => column.notNull())
      .addColumn('lifetime_id', 'text')
      .addColumn('lifetime_seq', 'integer')
      .execute();
  },
};
