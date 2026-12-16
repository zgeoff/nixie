import type { Schema } from '@heynixie/core';

// The rows hold structure only: kinds, IDs, counts and outcomes. Every word stays sealed in its
// event, and a turn reads it from there. loop_forgets lists each forget: an erasure of a subject
// by a person's or the assistant's call, never by a feature's own work.
export const LOOP_SCHEMA: Schema = {
  owner: 'loop',
  revisions: [
    {
      name: 'create-records',
      statements: [
        `CREATE TABLE loop_records (
          event_id TEXT PRIMARY KEY,
          seq INTEGER NOT NULL UNIQUE,
          at_ms INTEGER NOT NULL,
          thread_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          open_json TEXT NOT NULL,
          erased INTEGER NOT NULL CHECK (erased IN (0, 1))
        ) STRICT`,
        'CREATE INDEX loop_records_thread ON loop_records (thread_id, seq)',
      ],
    },
    {
      name: 'create-forgets',
      statements: [
        `CREATE TABLE loop_forgets (
          seq INTEGER PRIMARY KEY,
          subject_type TEXT NOT NULL,
          subject_id TEXT NOT NULL
        ) STRICT`,
      ],
    },
  ],
};
