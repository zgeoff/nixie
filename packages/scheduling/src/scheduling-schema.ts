import type { Schema } from '@heynixie/core';

export const schedulingSchema: Schema = {
  owner: 'scheduling',
  revisions: [
    {
      name: '0001-timers',
      statements: [
        `CREATE TABLE scheduling_timers (
          key TEXT PRIMARY KEY,
          topic TEXT NOT NULL,
          set_event_id TEXT NOT NULL,
          set_seq INTEGER NOT NULL,
          due_at_ms INTEGER NOT NULL,
          next_try_at_ms INTEGER NOT NULL,
          attempts INTEGER NOT NULL,
          state TEXT NOT NULL CHECK (state IN ('pending', 'fired'))
        ) STRICT`,
        'CREATE INDEX scheduling_timers_due ON scheduling_timers (state, next_try_at_ms, due_at_ms, key)',
      ],
    },
  ],
};
