import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

// Rebuilt from the code events. The tables hold IDs only.
export const CODE_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-runs-and-files',
    up: async (db) => {
      await sql`CREATE TABLE code_runs (
        run_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL UNIQUE,
        scope TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE TABLE code_files (
        file_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        event_id TEXT NOT NULL UNIQUE,
        scope TEXT NOT NULL,
        bytes INTEGER NOT NULL,
        media_type TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX code_files_run ON code_files (run_id)`.execute(db);

      await sql`CREATE TABLE code_sends (
        event_id TEXT PRIMARY KEY,
        file_id TEXT NOT NULL,
        scope TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX code_sends_file ON code_sends (file_id)`.execute(db);
    },
  },

  // The files service keeps each file a run writes, and opens it to the thread that ran it.
  {
    name: 'keep-files-in-the-files-service',
    up: async (db) => {
      await sql`DROP TABLE code_sends`.execute(db);
      await sql`DROP TABLE code_files`.execute(db);
      await sql`DROP TABLE code_runs`.execute(db);

      await sql`CREATE TABLE code_runs (
        run_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL UNIQUE) STRICT`.execute(db);

      await sql`CREATE TABLE code_outputs (
        file_id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        event_id TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX code_outputs_run ON code_outputs (run_id)`.execute(db);
    },
  },
  {
    name: 'record-sent-files',
    up: async (db) => {
      await sql`CREATE TABLE code_sends (
        event_id TEXT PRIMARY KEY,
        file_id TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX code_sends_file ON code_sends (file_id)`.execute(db);
    },
  },
  {
    name: 'mark-kept-streams',
    up: async (db) => {
      await sql`ALTER TABLE code_outputs ADD COLUMN is_stream INTEGER NOT NULL DEFAULT 0`.execute(
        db,
      );
    },
  },
  {
    name: 'drop-run-output-links',
    up: async (db) => {
      await sql`DROP TABLE code_outputs`.execute(db);
      await sql`DROP TABLE code_runs`.execute(db);
      await sql`CREATE TABLE code_runs (run_id TEXT PRIMARY KEY) STRICT`.execute(db);

      await sql`CREATE TABLE code_outputs (
        file_id TEXT PRIMARY KEY,
        is_stream INTEGER NOT NULL) STRICT`.execute(db);
    },
  },
];
