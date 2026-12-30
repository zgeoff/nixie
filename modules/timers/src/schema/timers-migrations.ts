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
  {
    // The projections' new versions fill the tables at the next start.
    name: 'keep-every-copy-and-passed-times',
    up: async (db) => {
      await sql`DROP TABLE timers_timers`.execute(db);
      await sql`DROP TABLE timers_repeats`.execute(db);

      await sql`CREATE TABLE timers_timers (
        key TEXT PRIMARY KEY,
        topic TEXT NOT NULL,
        set_event_id TEXT NOT NULL,
        set_seq INTEGER NOT NULL,
        due_at_ms INTEGER NOT NULL,
        next_try_at_ms INTEGER NOT NULL,
        attempts INTEGER NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('pending', 'fired')),
        copies TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX timers_timers_due ON timers_timers (state, next_try_at_ms, due_at_ms, key)`.execute(
        db,
      );

      await sql`CREATE TABLE timers_repeats (
        key TEXT PRIMARY KEY,
        topic TEXT NOT NULL,
        set_event_id TEXT NOT NULL,
        after_ms INTEGER NOT NULL,
        handled_key TEXT,
        slot_ms INTEGER,
        timer_key TEXT,
        is_postponed INTEGER NOT NULL,
        zone TEXT,
        copies TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE TABLE timers_passed (
        event_id TEXT PRIMARY KEY,
        topic TEXT NOT NULL,
        key TEXT NOT NULL,
        due_at_ms INTEGER NOT NULL,
        came_at_ms INTEGER,
        missed INTEGER NOT NULL,
        reason TEXT CHECK (reason IN ('too-late', 'catch-up-off', 'outside-hours')),
        CHECK ((came_at_ms IS NULL) = (reason IS NOT NULL))) STRICT`.execute(db);

      await sql`CREATE INDEX timers_passed_topic ON timers_passed (topic, due_at_ms)`.execute(db);
    },
  },
  {
    name: 'rename-timer-subjects',
    up: async (db) => {
      await db.schema.alterTable('timers_timers').renameColumn('copies', 'subjects').execute();
      await db.schema.alterTable('timers_repeats').renameColumn('copies', 'subjects').execute();
    },
  },
  {
    name: 'drop-timers-passed',
    up: async (db) => {
      await db.schema.dropTable('timers_passed').execute();
    },
  },
];
