import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

// Every table is rebuilt from the events of screens. They hold IDs, times and sizes alone: each word
// stays in its sealed event.
export const SCREENS_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-screens',
    up: async (db) => {
      await sql`CREATE TABLE screens_screens (
        screen_id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL UNIQUE,
        is_wall INTEGER NOT NULL,
        is_on INTEGER NOT NULL,
        is_online INTEGER NOT NULL,
        online_changed_at_ms INTEGER NOT NULL,
        show_event_id TEXT,
        show_ends_at_ms INTEGER,
        show_waits_ms INTEGER,
        idle_event_id TEXT,
        layout_event_id TEXT,
        woke_at_ms TEXT NOT NULL,
        last_seq INTEGER NOT NULL) STRICT`.execute(db);

      await sql`CREATE TABLE screens_regions (
        screen_id TEXT NOT NULL,
        region_id TEXT NOT NULL,
        place INTEGER NOT NULL,
        shown_id TEXT,
        instance_id TEXT,
        ends_at_ms INTEGER,
        action_id TEXT,
        previous_shown_id TEXT,
        previous_instance_id TEXT,
        previous_action_id TEXT,
        PRIMARY KEY (screen_id, region_id)) STRICT`.execute(db);

      await sql`CREATE TABLE screens_layouts (
        layout_id TEXT PRIMARY KEY,
        screen_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        saved_at_ms INTEGER NOT NULL,
        instances TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX screens_layouts_screen ON screens_layouts (screen_id)`.execute(db);

      await sql`CREATE TABLE screens_widgets (
        widget_id TEXT PRIMARY KEY,
        revision INTEGER NOT NULL,
        event_id TEXT NOT NULL,
        action_id TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE TABLE screens_widget_files (
        widget_id TEXT NOT NULL,
        file_id TEXT NOT NULL,
        digest TEXT NOT NULL,
        bytes INTEGER NOT NULL,
        is_photo INTEGER NOT NULL,
        PRIMARY KEY (widget_id, file_id)) STRICT`.execute(db);

      await sql`CREATE TABLE screens_instances (
        instance_id TEXT PRIMARY KEY,
        widget_id TEXT NOT NULL,
        event_id TEXT NOT NULL,
        is_retired INTEGER NOT NULL,
        changed_seq INTEGER NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX screens_instances_widget ON screens_instances (widget_id)`.execute(db);

      await sql`CREATE TABLE screens_packages (
        package_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        digest TEXT NOT NULL UNIQUE,
        file_id TEXT NOT NULL,
        bytes INTEGER NOT NULL,
        paths TEXT NOT NULL) STRICT`.execute(db);
    },
  },
];
