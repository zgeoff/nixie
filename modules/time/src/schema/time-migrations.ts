import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const TIME_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-timers',
    up: async (db) => {
      await sql`CREATE TABLE time_timers (
        wait_id TEXT PRIMARY KEY,
        name TEXT NOT NULL CHECK (name IN ('at', 'repeats')),
        timer_key TEXT NOT NULL) STRICT`.execute(db);
    },
  },
];
