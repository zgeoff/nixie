import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

// Rebuilt from the computer's events.
export const COMPUTER_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-views-openings-and-control',
    up: async (db) => {
      await sql`CREATE TABLE computer_views (
        view_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL UNIQUE,
        seq INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('page', 'screen')),
        guest TEXT NOT NULL,
        tab TEXT,
        page INTEGER,
        text_id TEXT,
        picture_id TEXT,
        viewed_at_ms INTEGER NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX computer_views_tab ON computer_views (tab, seq)`.execute(db);
      await sql`CREATE INDEX computer_views_seq ON computer_views (seq)`.execute(db);

      await sql`CREATE TABLE computer_openings (
        action_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL UNIQUE,
        seq INTEGER NOT NULL,
        opened_at_ms INTEGER NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX computer_openings_seq ON computer_openings (seq)`.execute(db);

      await sql`CREATE TABLE computer_sites_to_clear (
        clearing_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL UNIQUE) STRICT`.execute(db);

      await sql`CREATE TABLE computer_control (
        desktop_id TEXT PRIMARY KEY,
        files_changed_seq INTEGER NOT NULL,
        held_by TEXT,
        held_since_ms INTEGER,
        held_thread TEXT,
        held_seq INTEGER NOT NULL,
        handed_back_event_id TEXT,
        ask_event_id TEXT,
        ask_thread TEXT,
        asked_at_ms INTEGER,
        ask_lapses_at_ms INTEGER,
        ask_seq INTEGER NOT NULL) STRICT`.execute(db);
    },
  },
  {
    name: 'add-view-action',
    up: async (db) => {
      await sql`ALTER TABLE computer_views ADD COLUMN action_id TEXT`.execute(db);
    },
  },
];
