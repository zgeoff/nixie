import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const HELD_LEGACY_STARTS_MIGRATION: Migration = {
  name: 'show-held-legacy-starts',
  up: async (db) => {
    await sql`CREATE TABLE conversation_held_legacy_starts (
      wait_id TEXT PRIMARY KEY,
      reason TEXT NOT NULL
    ) STRICT`.execute(db);
  },
};
