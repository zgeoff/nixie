import type { Schema } from '@heynixie/core';

// Released revisions never change. Add a new revision for each change. The table holds IDs, times,
// keyed digests, schedules and state only: the name, the brief and each reply stay in their sealed
// events.
export const TASKS_SCHEMA: Schema = {
  owner: 'tasks',
  revisions: [
    {
      name: 'create-items',
      statements: [
        `CREATE TABLE tasks_items (
          task_id TEXT PRIMARY KEY,
          job_id TEXT,
          started_event_id TEXT NOT NULL,
          name_digest TEXT NOT NULL,
          brief_digest TEXT NOT NULL,
          state TEXT NOT NULL CHECK (
            state IN ('running', 'idle', 'done', 'failed', 'interrupted', 'stopped')
          ),
          tools TEXT NOT NULL,
          run_event_id TEXT NOT NULL,
          run_at_ms INTEGER NOT NULL,
          reply_event_id TEXT,
          reply_seq INTEGER,
          created_at_ms INTEGER NOT NULL,
          ended_at_ms INTEGER,
          cleaned INTEGER NOT NULL CHECK (cleaned IN (0, 1))
        ) STRICT`,
        'CREATE INDEX tasks_items_state ON tasks_items (state, created_at_ms)',
        'CREATE INDEX tasks_items_repeat ON tasks_items (name_digest, brief_digest, state)',
        'CREATE INDEX tasks_items_job ON tasks_items (job_id, state)',
        `CREATE TABLE tasks_jobs (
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
          fires INTEGER NOT NULL,
          skips INTEGER NOT NULL,
          task_id TEXT NOT NULL,
          queued_slot_ms INTEGER,
          created_at_ms INTEGER NOT NULL
        ) STRICT`,
        'CREATE INDEX tasks_jobs_repeat ON tasks_jobs (name_digest, brief_digest, state)',

        // A forgotten task whose turn may still write. ready: the turn ended.
        `CREATE TABLE tasks_forgets (
          task_id TEXT PRIMARY KEY,
          boot_id TEXT NOT NULL,
          ready INTEGER NOT NULL CHECK (ready IN (0, 1)),
          forgotten_at_ms INTEGER NOT NULL
        ) STRICT`,
      ],
    },
  ],
};
