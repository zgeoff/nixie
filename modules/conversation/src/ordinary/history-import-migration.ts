import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const HISTORY_IMPORT_MIGRATION: Migration = {
  name: 'keep-imported-thread-history',
  up: async (db) => {
    await sql`CREATE TABLE conversation_history_imports (
      thread_id TEXT PRIMARY KEY,
      membership_id TEXT NOT NULL,
      source_key TEXT NOT NULL UNIQUE,
      title_event_id TEXT NOT NULL
    ) STRICT`.execute(db);
  },
};
