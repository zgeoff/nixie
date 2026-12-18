import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const WAKES_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-rules',
    up: async (db) => {
      await sql`CREATE TABLE wakes_rules (
        rule_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        source TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        since_ms INTEGER NOT NULL,
        until_ms INTEGER,
        window_ms INTEGER NOT NULL,
        last_wake_at_ms INTEGER
      ) STRICT`.execute(db);
    },
  },
];
