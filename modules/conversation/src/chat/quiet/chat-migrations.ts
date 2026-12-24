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
  {
    // The projection's new version fills the column at the next start.
    name: 'keep-quiet-count',
    up: async (db) => {
      await sql`ALTER TABLE conversation_quiet ADD COLUMN after_ms INTEGER NOT NULL DEFAULT 0`.execute(
        db,
      );
    },
  },
  {
    name: 'create-stopped',
    up: async (db) => {
      await sql`CREATE TABLE conversation_stopped (
        send_id TEXT PRIMARY KEY,
        action_id TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX conversation_stopped_action ON conversation_stopped (action_id)`.execute(
        db,
      );
    },
  },
];
