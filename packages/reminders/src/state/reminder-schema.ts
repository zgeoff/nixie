import type { Schema } from '@heynixie/core';

// Released revisions never change. Add a new revision for each change.
export const REMINDER_SCHEMA: Schema = {
  owner: 'reminders',
  revisions: [
    {
      name: 'create-items',
      statements: [
        `CREATE TABLE reminders_items (
          reminder_id TEXT PRIMARY KEY,
          occurrence_id TEXT NOT NULL UNIQUE,
          owner_id TEXT NOT NULL,
          text TEXT NOT NULL,
          due_at_ms INTEGER NOT NULL,
          state TEXT NOT NULL CHECK (state IN ('scheduled', 'waiting', 'failing', 'delivered', 'cancelled')),
          attempts INTEGER NOT NULL,
          last_reason TEXT,
          receipt TEXT,
          created_at_ms INTEGER NOT NULL,
          settled_at_ms INTEGER
        ) STRICT`,
        'CREATE INDEX reminders_items_owner_due ON reminders_items (owner_id, due_at_ms)',
        'CREATE INDEX reminders_items_due ON reminders_items (due_at_ms)',
      ],
    },
  ],
};
