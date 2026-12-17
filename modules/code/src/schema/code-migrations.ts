import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

// Rebuilt from the code events. The tables hold IDs, sizes and scopes only: the program's output,
// each file's path and its bytes stay in sealed events.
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
];
