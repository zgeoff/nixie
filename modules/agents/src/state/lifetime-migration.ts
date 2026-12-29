import type { Migration } from '@heynixie/kernel';

// Each added agent's lifetime now, and the log's place of the event that gave it.
export const LIFETIME_MIGRATION: Migration = {
  name: 'add-agent-lifetimes',
  up: async (db) => {
    await db.schema.alterTable('agents_identities').addColumn('lifetime_id', 'text').execute();
    await db.schema.alterTable('agents_identities').addColumn('lifetime_seq', 'integer').execute();
  },
};
