import type { Schema } from '@heynixie/core';

// Released revisions never change. Add a new revision for each change. The table holds IDs, times
// and state only: the text and each reason stay in their sealed events, named by event ID.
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
          set_event_id TEXT NOT NULL,
          due_at_ms INTEGER NOT NULL,
          state TEXT NOT NULL CHECK (state IN ('scheduled', 'waiting', 'failing', 'delivered', 'cancelled')),
          attempts INTEGER NOT NULL,
          last_reason_event_id TEXT,
          last_reason_seq INTEGER,
          receipt_event_id TEXT,
          receipt_seq INTEGER,
          created_at_ms INTEGER NOT NULL,
          settled_at_ms INTEGER
        ) STRICT`,
        'CREATE INDEX reminders_items_owner_due ON reminders_items (owner_id, due_at_ms)',
        'CREATE INDEX reminders_items_due ON reminders_items (due_at_ms)',
        `CREATE TABLE reminders_sources (
          reminder_id TEXT NOT NULL,
          source_event_id TEXT NOT NULL,
          PRIMARY KEY (reminder_id, source_event_id)
        ) STRICT`,
      ],
    },
  ],
};
