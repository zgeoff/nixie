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
        tab_number INTEGER NOT NULL,
        page INTEGER,
        text_id TEXT,
        picture_id TEXT,
        viewed_at_ms INTEGER NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX computer_views_tab ON computer_views (tab, seq)`.execute(db);
      await sql`CREATE INDEX computer_views_tab_number ON computer_views (tab_number)`.execute(db);
      await sql`CREATE INDEX computer_views_viewed ON computer_views (viewed_at_ms)`.execute(db);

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
        held_seq INTEGER NOT NULL,
        handed_back_event_id TEXT,
        ask_event_id TEXT,
        ask_thread TEXT,
        ask_lapses_at_ms INTEGER,
        ask_seq INTEGER NOT NULL) STRICT`.execute(db);
    },
  },
];
