import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const FILES_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-files',
    up: async (db) => {
      await sql`CREATE TABLE files_files (
        file_id TEXT PRIMARY KEY,
        state TEXT NOT NULL,
        staged_at_ms INTEGER NOT NULL,
        event_id TEXT,
        feature TEXT,
        media_type TEXT,
        rule_type TEXT,
        bytes INTEGER
      ) STRICT`.execute(db);

      await sql`CREATE TABLE files_opens (
        file_id TEXT NOT NULL,
        thread_id TEXT NOT NULL,
        PRIMARY KEY (file_id, thread_id)
      ) STRICT, WITHOUT ROWID`.execute(db);

      // The sealed bytes, when the distribution keeps them in nixie's own store.
      await sql`CREATE TABLE files_contents (
        file_id TEXT PRIMARY KEY,
        sealed BLOB NOT NULL
      ) STRICT`.execute(db);
    },
  },
];
