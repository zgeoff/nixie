import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const CHAT_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-quiet',
    up: async (db) => {
      await sql`CREATE TABLE conversation_quiet (
        wait_id TEXT PRIMARY KEY,
        timer_key TEXT NOT NULL) STRICT`.execute(db);
    },
  },
];
