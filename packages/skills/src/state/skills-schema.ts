import type { Schema } from '@heynixie/core';

// Released revisions never change. Add a new revision for each change. The table holds names,
// versions and state only: each skill's files stay in their sealed skills.written event.
export const SKILLS_SCHEMA: Schema = {
  owner: 'skills',
  revisions: [
    {
      name: 'create-written',
      statements: [
        `CREATE TABLE skills_written (
          name TEXT PRIMARY KEY,
          written_event_id TEXT NOT NULL,
          version TEXT NOT NULL,
          state TEXT NOT NULL CHECK (state IN ('active', 'retired')),
          written_at_ms INTEGER NOT NULL
        ) STRICT`,
      ],
    },
  ],
};
