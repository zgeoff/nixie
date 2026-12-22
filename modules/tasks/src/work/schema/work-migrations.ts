import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';
import { tasksSettings } from '../../settings/tasks-settings.ts';

// The tables hold IDs, times, keyed digests, counts and state only: the name, the brief and each
// reply stay in their sealed events, named by event ID.
export const WORK_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-tasks-and-runs',
    up: async (db) => {
      await sql`CREATE TABLE tasks_tasks (
        task_id TEXT PRIMARY KEY,
        created_event_id TEXT NOT NULL,
        is_ongoing INTEGER NOT NULL CHECK (is_ongoing IN (0, 1)),
        actions TEXT,
        has_persona INTEGER NOT NULL CHECK (has_persona IN (0, 1)),
        has_memory INTEGER NOT NULL CHECK (has_memory IN (0, 1)),
        limit_turns INTEGER,
        limit_dollars REAL,
        created_at_ms INTEGER NOT NULL,
        ending_event_id TEXT,
        state TEXT NOT NULL CHECK (
          state IN ('open', 'done', 'failed', 'stopped', 'ended', 'skipped')
        ),
        ended_at_ms INTEGER,
        wait_break TEXT,
        reply_event_id TEXT
      ) STRICT`.execute(db);

      await sql`CREATE INDEX tasks_tasks_state ON tasks_tasks (state, created_at_ms)`.execute(db);

      await sql`CREATE TABLE tasks_runs (
        run_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('open', 'done', 'failed', 'stopped')),
        limit_turns INTEGER,
        limit_dollars REAL,
        used_turns INTEGER NOT NULL,
        used_dollars REAL NOT NULL,
        limit_meter TEXT CHECK (limit_meter IN ('turns', 'dollars', 'unpriced', 'no-price')),
        reply_event_id TEXT,
        opened_seq INTEGER NOT NULL,
        is_transcript_erased INTEGER NOT NULL CHECK (is_transcript_erased IN (0, 1))
      ) STRICT`.execute(db);

      await sql`CREATE INDEX tasks_runs_task ON tasks_runs (task_id, state, opened_seq)`.execute(
        db,
      );

      await sql`CREATE INDEX tasks_runs_meter ON tasks_runs (limit_meter, state)`.execute(db);

      await sql`CREATE INDEX tasks_runs_transcript ON tasks_runs (is_transcript_erased, state)`.execute(
        db,
      );
    },
  },
  ...tasksSettings.migrations,
];
