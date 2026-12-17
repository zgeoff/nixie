import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

// One row per reminder, rebuilt from the reminders events. The table holds IDs, times and state
// only: the text and each reason stay in their sealed events, named by event ID.
export const REMINDER_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-items',
    up: async (db) => {
      await sql`CREATE TABLE reminders_items (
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
        settled_at_ms INTEGER) STRICT`.execute(db);

      await sql`CREATE INDEX reminders_items_owner_due ON reminders_items (owner_id, due_at_ms)`.execute(
        db,
      );

      await sql`CREATE INDEX reminders_items_due ON reminders_items (due_at_ms)`.execute(db);
    },
  },
];
