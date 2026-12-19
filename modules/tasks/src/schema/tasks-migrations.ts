import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';
import { tasksSettings } from '../settings/tasks-settings.ts';

// The tables hold IDs, times, keyed digests, schedules, counts and state only: the name, the brief
// and each reply or message stay in their sealed events, named by event ID.
export const TASKS_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-tables',
    up: async (db) => {
      await sql`CREATE TABLE tasks_items (
        task_id TEXT PRIMARY KEY,
        job_id TEXT,
        started_event_id TEXT NOT NULL,
        name_digest TEXT NOT NULL,
        brief_digest TEXT NOT NULL,
        state TEXT NOT NULL CHECK (
          state IN ('running', 'idle', 'limited', 'done', 'failed', 'interrupted', 'stopped')
        ),
        tools TEXT NOT NULL,
        reach TEXT NOT NULL,
        run_event_id TEXT NOT NULL,
        run_id TEXT,
        run_at_ms INTEGER NOT NULL,
        reply_event_id TEXT,
        reply_seq INTEGER,
        created_at_ms INTEGER NOT NULL,
        ended_at_ms INTEGER,
        cleaned INTEGER NOT NULL CHECK (cleaned IN (0, 1)),
        hop INTEGER NOT NULL,
        read_message_id TEXT,
        starter_thread TEXT,
        limit_turns INTEGER,
        limit_dollars REAL,
        used_turns INTEGER NOT NULL,
        used_dollars REAL NOT NULL,
        limit_meter TEXT CHECK (limit_meter IN ('turns', 'dollars', 'unpriced')),
        model TEXT,
        memory TEXT NOT NULL CHECK (memory IN ('none', 'read')),
        context TEXT NOT NULL CHECK (context IN ('fresh', 'continuing'))
      ) STRICT`.execute(db);

      await sql`CREATE INDEX tasks_items_state ON tasks_items (state, created_at_ms)`.execute(db);

      await sql`CREATE INDEX tasks_items_repeat ON tasks_items (name_digest, brief_digest, state)`.execute(
        db,
      );

      await sql`CREATE INDEX tasks_items_job ON tasks_items (job_id, state)`.execute(db);
      await sql`CREATE INDEX tasks_items_run ON tasks_items (run_id)`.execute(db);

      await sql`CREATE TABLE tasks_jobs (
        job_id TEXT PRIMARY KEY,
        scheduled_event_id TEXT NOT NULL,
        name_digest TEXT NOT NULL,
        brief_digest TEXT NOT NULL,
        tools TEXT NOT NULL,
        trigger TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('scheduled', 'unscheduled', 'spent')),
        after_ms INTEGER NOT NULL,
        next_fire_at_ms INTEGER,
        armed_key TEXT,
        armed_zone TEXT,
        fires INTEGER NOT NULL,
        skips INTEGER NOT NULL,
        task_id TEXT NOT NULL,
        limit_turns INTEGER,
        limit_dollars REAL,
        created_at_ms INTEGER NOT NULL
      ) STRICT`.execute(db);

      await sql`CREATE INDEX tasks_jobs_repeat ON tasks_jobs (name_digest, brief_digest, state)`.execute(
        db,
      );

      // A forgotten task whose turn may still write. ready: the turn ended.
      await sql`CREATE TABLE tasks_forgets (
        task_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        boot_id TEXT NOT NULL,
        ready INTEGER NOT NULL CHECK (ready IN (0, 1)),
        forgotten_at_ms INTEGER NOT NULL
      ) STRICT`.execute(db);

      // Messages between tasks and the main thread, other features' items for a task, and each
      // report or notice that reached the main thread. run_event_id is null for the main thread
      // and for a message that waits for the next run.
      await sql`CREATE TABLE tasks_messages (
        message_id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('message', 'report', 'notice')),
        from_task TEXT NOT NULL,
        to_task TEXT NOT NULL,
        hop INTEGER NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('sent', 'held', 'next-run')),
        wakes INTEGER NOT NULL CHECK (wakes IN (0, 1)),
        run_event_id TEXT,
        sent_at_ms INTEGER NOT NULL,
        sender TEXT,
        source_type TEXT,
        source_id TEXT,
        delivery_key TEXT
      ) STRICT`.execute(db);

      await sql`CREATE INDEX tasks_messages_to ON tasks_messages (to_task, run_event_id, state)`.execute(
        db,
      );

      await sql`CREATE INDEX tasks_messages_key ON tasks_messages (to_task, sender, delivery_key)`.execute(
        db,
      );
    },
  },
  ...tasksSettings.migrations,
];
