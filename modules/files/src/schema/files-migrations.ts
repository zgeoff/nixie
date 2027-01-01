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
        bytes INTEGER,
        saved_seq INTEGER,
        saved_at_ms INTEGER,
        made_with_type TEXT,
        made_with_id TEXT,
        is_listed INTEGER NOT NULL DEFAULT 1,
        thread_id TEXT
      ) STRICT`.execute(db);

      await sql`CREATE INDEX files_files_by_saved ON files_files (saved_seq)`.execute(db);

      await sql`CREATE INDEX files_private_owner ON files_files (made_with_type, made_with_id)
        WHERE is_listed = 0`.execute(db);

      // The sealed bytes, when the distribution keeps them in nixie's own store.
      await sql`CREATE TABLE files_contents (
        file_id TEXT PRIMARY KEY,
        sealed BLOB NOT NULL
      ) STRICT`.execute(db);
    },
  },
];
