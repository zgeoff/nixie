import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const CODE_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-runs-and-files',
    up: async (db) => {
      await sql`CREATE TABLE code_runs (run_id TEXT PRIMARY KEY) STRICT`.execute(db);

      await sql`CREATE TABLE code_outputs (
        file_id TEXT PRIMARY KEY,
        is_stream INTEGER NOT NULL) STRICT`.execute(db);

      await sql`CREATE TABLE code_sends (
        event_id TEXT PRIMARY KEY,
        file_id TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX code_sends_file ON code_sends (file_id)`.execute(db);
    },
  },
];
