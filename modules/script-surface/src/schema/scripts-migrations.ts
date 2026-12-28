import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const SCRIPTS_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-scripts',
    up: async (db) => {
      await sql`CREATE TABLE scripts_scripts (
        script_id TEXT PRIMARY KEY,
        action_id TEXT NOT NULL,
        starter_id TEXT NOT NULL,
        cause TEXT NOT NULL,
        started_at_ms INTEGER NOT NULL,
        started_event_id TEXT NOT NULL,
        zone TEXT,
        functions TEXT,
        seed TEXT,
        state TEXT NOT NULL CHECK (state IN ('open', 'returned', 'threw', 'stopped')),
        is_told INTEGER NOT NULL CHECK (is_told IN (0, 1)),
        outcome_id TEXT,
        reported_event_id TEXT) STRICT`.execute(db);

      await sql`CREATE INDEX scripts_scripts_open ON scripts_scripts (state)
        WHERE state = 'open'`.execute(db);

      await sql`CREATE TABLE scripts_heard (
        script_id TEXT NOT NULL,
        place INTEGER NOT NULL,
        operation TEXT NOT NULL,
        count INTEGER NOT NULL,
        kind TEXT NOT NULL,
        action_id TEXT,
        event_id TEXT NOT NULL,
        sources TEXT NOT NULL,
        is_private INTEGER NOT NULL CHECK (is_private IN (0, 1)),
        PRIMARY KEY (script_id, place)) STRICT`.execute(db);
    },
  },
  {
    name: 'drop-is-private',
    up: async (db) => {
      await sql`ALTER TABLE scripts_heard DROP COLUMN is_private`.execute(db);
    },
  },
  {
    name: 'drop-call-sources',
    up: async (db) => {
      await db.schema.alterTable('scripts_heard').dropColumn('sources').execute();
    },
  },
];
