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
  {
    name: 'keep-definitions-asks-and-changes',

    // Both tables are built again from the events, as the projection's new version asks.
    up: async (db) => {
      await sql`DROP TABLE tasks_runs`.execute(db);
      await sql`DROP TABLE tasks_tasks`.execute(db);

      await sql`CREATE TABLE tasks_tasks (
        task_id TEXT PRIMARY KEY,
        definition_event_id TEXT NOT NULL,
        definition TEXT NOT NULL,
        is_ongoing INTEGER NOT NULL CHECK (is_ongoing IN (0, 1)),
        thread_id TEXT,
        created_at_ms INTEGER NOT NULL,
        ending_event_id TEXT,
        state TEXT NOT NULL CHECK (
          state IN ('open', 'done', 'failed', 'stopped', 'ended', 'skipped')
        ),
        ended_at_ms INTEGER,
        wait_break TEXT,
        reply_event_id TEXT,
        card TEXT NOT NULL CHECK (card IN ('none', 'waiting', 'yes', 'no', 'covered')),
        card_since_ms INTEGER NOT NULL,
        started_by TEXT
      ) STRICT`.execute(db);

      await sql`CREATE INDEX tasks_tasks_state ON tasks_tasks (state, created_at_ms)`.execute(db);
      await sql`CREATE INDEX tasks_tasks_starter ON tasks_tasks (started_by)`.execute(db);

      await sql`CREATE TABLE tasks_ancestors (
        task_id TEXT NOT NULL,
        ancestor_id TEXT NOT NULL,
        depth INTEGER NOT NULL,
        PRIMARY KEY (task_id, ancestor_id)
      ) STRICT`.execute(db);

      await sql`CREATE INDEX tasks_ancestors_ancestor ON tasks_ancestors (ancestor_id)`.execute(db);

      await sql`CREATE TABLE tasks_pending (
        task_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        fields TEXT NOT NULL,
        definition TEXT NOT NULL,
        cause TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        undoes TEXT,
        since_ms INTEGER NOT NULL
      ) STRICT`.execute(db);

      await sql`CREATE TABLE tasks_runs (
        run_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        definition_event_id TEXT NOT NULL,
        definition TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('open', 'done', 'failed', 'stopped')),
        limit_turns INTEGER,
        limit_dollars REAL,
        used_turns INTEGER NOT NULL,
        used_dollars REAL NOT NULL,
        limit_meter TEXT CHECK (
          limit_meter IN ('turns', 'dollars', 'unpriced', 'no-price', 'limits-damaged')
        ),
        reply_event_id TEXT,
        reply_seq INTEGER,
        failure_event_id TEXT,
        opened_seq INTEGER NOT NULL,
        opened_at_ms INTEGER NOT NULL,
        ended_at_ms INTEGER,
        last_active_at_ms INTEGER NOT NULL,
        started_on TEXT,
        due_at_ms INTEGER,
        is_late INTEGER NOT NULL CHECK (is_late IN (0, 1)),
        has_unheard INTEGER NOT NULL CHECK (has_unheard IN (0, 1)),
        is_card_held INTEGER NOT NULL CHECK (is_card_held IN (0, 1)),
        is_unawaited INTEGER NOT NULL CHECK (is_unawaited IN (0, 1)),
        is_transcript_erased INTEGER NOT NULL CHECK (is_transcript_erased IN (0, 1))
      ) STRICT`.execute(db);

      await sql`CREATE INDEX tasks_runs_task ON tasks_runs (task_id, state, opened_seq)`.execute(
        db,
      );

      await sql`CREATE INDEX tasks_runs_thread ON tasks_runs (thread_id, opened_seq)`.execute(db);
      await sql`CREATE INDEX tasks_runs_opened ON tasks_runs (state, opened_seq)`.execute(db);
      await sql`CREATE INDEX tasks_runs_meter ON tasks_runs (limit_meter, state)`.execute(db);

      await sql`CREATE INDEX tasks_runs_transcript ON tasks_runs (is_transcript_erased, state)`.execute(
        db,
      );

      await sql`CREATE TABLE tasks_skipped (
        event_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        wait_id TEXT NOT NULL,
        at_ms INTEGER NOT NULL,
        reason TEXT NOT NULL CHECK (reason IN ('held', 'working'))
      ) STRICT`.execute(db);

      await sql`CREATE INDEX tasks_skipped_task ON tasks_skipped (task_id, at_ms)`.execute(db);

      await sql`CREATE TABLE tasks_waits (
        wait_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL
      ) STRICT`.execute(db);

      await sql`CREATE INDEX tasks_waits_task ON tasks_waits (task_id)`.execute(db);

      await sql`CREATE TABLE tasks_asks (
        run_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        asked TEXT NOT NULL,
        message_keys TEXT NOT NULL,
        asked_seq INTEGER NOT NULL,
        since_ms INTEGER NOT NULL,
        PRIMARY KEY (run_id, asked)
      ) STRICT`.execute(db);

      await sql`CREATE INDEX tasks_asks_asked ON tasks_asks (asked)`.execute(db);

      await sql`CREATE TABLE tasks_kept (
        event_id TEXT PRIMARY KEY,
        seq INTEGER NOT NULL,
        task_id TEXT NOT NULL,
        from_task_id TEXT,
        sent_by TEXT NOT NULL CHECK (sent_by IN ('task', 'thread', 'user')),
        from_thread_id TEXT,
        actor_id TEXT NOT NULL,
        action_id TEXT,
        at_ms INTEGER NOT NULL
      ) STRICT`.execute(db);

      await sql`CREATE INDEX tasks_kept_task ON tasks_kept (task_id, seq)`.execute(db);

      await sql`CREATE TABLE tasks_unwoken (
        message_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        task_id TEXT NOT NULL
      ) STRICT`.execute(db);

      await sql`CREATE INDEX tasks_unwoken_event ON tasks_unwoken (event_id)`.execute(db);
      await sql`CREATE INDEX tasks_unwoken_task ON tasks_unwoken (task_id)`.execute(db);

      await sql`CREATE TABLE tasks_changes (
        change_id TEXT PRIMARY KEY,
        seq INTEGER NOT NULL,
        task_id TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('scheduled', 'changed', 'removed')),
        actor_id TEXT NOT NULL,
        at_ms INTEGER NOT NULL,
        is_on_trigger INTEGER NOT NULL CHECK (is_on_trigger IN (0, 1)),
        definition_event_id TEXT NOT NULL,
        before_event_id TEXT,
        before_definition TEXT,
        is_undone INTEGER NOT NULL CHECK (is_undone IN (0, 1))
      ) STRICT`.execute(db);

      await sql`CREATE INDEX tasks_changes_task ON tasks_changes (task_id, seq)`.execute(db);
      await sql`CREATE INDEX tasks_changes_shown ON tasks_changes (is_on_trigger, seq)`.execute(db);
    },
  },
];
