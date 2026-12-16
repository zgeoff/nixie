import type { Schema } from '@heynixie/core';

// Released revisions never change. Add a new revision for each change. The table holds IDs, times,
// keyed digests and state only: the name, the brief and each reply stay in their sealed events.
export const TASKS_SCHEMA: Schema = {
  owner: 'tasks',
  revisions: [
    {
      name: 'create-items',
      statements: [
        `CREATE TABLE tasks_items (
          task_id TEXT PRIMARY KEY,
          started_event_id TEXT NOT NULL,
          name_digest TEXT NOT NULL,
          brief_digest TEXT NOT NULL,
          state TEXT NOT NULL CHECK (state IN ('running', 'done', 'failed', 'interrupted', 'stopped')),
          tools TEXT NOT NULL,
          reply_event_id TEXT,
          reply_seq INTEGER,
          created_at_ms INTEGER NOT NULL,
          ended_at_ms INTEGER,
          cleaned INTEGER NOT NULL CHECK (cleaned IN (0, 1))
        ) STRICT`,
        'CREATE INDEX tasks_items_state ON tasks_items (state, created_at_ms)',
        'CREATE INDEX tasks_items_repeat ON tasks_items (name_digest, brief_digest, state)',
      ],
    },
  ],
};
