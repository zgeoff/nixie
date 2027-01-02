import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const THREAD_TITLE_MIGRATION: Migration = {
  name: 'keep-thread-title-reference',
  up: async (db) => {
    await sql`ALTER TABLE conversation_threads ADD COLUMN title_event_id TEXT`.execute(db);
  },
};
