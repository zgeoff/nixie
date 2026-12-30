import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

// One row per reminder, rebuilt from the reminders events. The table holds IDs, times and state
// only: the words and the time stay in their sealed event, named by event ID.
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
        state TEXT NOT NULL CHECK (state IN ('scheduled', 'delivered', 'cancelled')),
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
  {
    name: 'create-items-with-repeats',
    up: async (db) => {
      await sql`DROP TABLE reminders_items`.execute(db);

      await sql`CREATE TABLE reminders_items (
        reminder_id TEXT PRIMARY KEY,
        content_event_id TEXT NOT NULL,
        repeats INTEGER NOT NULL CHECK (repeats IN (0, 1)),
        state TEXT NOT NULL CHECK (state IN ('scheduled', 'delivered', 'cancelled')),
        created_at_ms INTEGER NOT NULL,
        set_seq INTEGER NOT NULL,
        delivered_at_ms INTEGER,
        recent_ms TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX reminders_items_set ON reminders_items (set_seq)`.execute(db);
    },
  },
  {
    name: 'add-destinations-and-held-reasons',
    up: async (db) => {
      await sql`ALTER TABLE reminders_items ADD COLUMN thread_id TEXT`.execute(db);
      await sql`ALTER TABLE reminders_items ADD COLUMN agent_id TEXT`.execute(db);
      await sql`ALTER TABLE reminders_items ADD COLUMN held_reason TEXT`.execute(db);

      await sql`CREATE INDEX reminders_items_agent ON reminders_items (agent_id, state)`.execute(
        db,
      );
    },
  },
  {
    name: 'drop-agent-destination',
    up: async (db) => {
      await sql`DROP INDEX reminders_items_agent`.execute(db);
      await sql`ALTER TABLE reminders_items DROP COLUMN agent_id`.execute(db);
    },
  },
];
