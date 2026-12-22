import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const TIMERS_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-timers',
    up: async (db) => {
      await sql`CREATE TABLE timers_timers (
        key TEXT PRIMARY KEY,
        topic TEXT NOT NULL,
        set_event_id TEXT NOT NULL,
        set_seq INTEGER NOT NULL,
        due_at_ms INTEGER NOT NULL,
        next_try_at_ms INTEGER NOT NULL,
        attempts INTEGER NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('pending', 'fired')),
        copies_type TEXT,
        copies_id TEXT,
        CHECK ((copies_type IS NULL) = (copies_id IS NULL))) STRICT`.execute(db);

      await sql`CREATE INDEX timers_timers_due ON timers_timers (state, next_try_at_ms, due_at_ms, key)`.execute(
        db,
      );

      await sql`CREATE TABLE timers_repeats (
        key TEXT PRIMARY KEY,
        topic TEXT NOT NULL,
        set_event_id TEXT NOT NULL,
        after_ms INTEGER NOT NULL,
        slot_ms INTEGER,
        timer_key TEXT,
        is_postponed INTEGER NOT NULL,
        zone TEXT,
        copies_type TEXT,
        copies_id TEXT) STRICT`.execute(db);
    },
  },
  {
    name: 'add-repeat-handled-key',
    up: async (db) => {
      await sql`ALTER TABLE timers_repeats ADD COLUMN handled_key TEXT`.execute(db);
    },
  },
];
