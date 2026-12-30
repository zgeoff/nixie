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
  {
    name: 'add-files-list',
    up: async (db) => {
      await sql`ALTER TABLE files_files ADD COLUMN saved_seq INTEGER`.execute(db);
      await sql`ALTER TABLE files_files ADD COLUMN saved_at_ms INTEGER`.execute(db);
      await sql`ALTER TABLE files_files ADD COLUMN made_with_type TEXT`.execute(db);
      await sql`ALTER TABLE files_files ADD COLUMN made_with_id TEXT`.execute(db);

      await sql`ALTER TABLE files_files ADD COLUMN is_shared INTEGER NOT NULL DEFAULT 0`.execute(
        db,
      );

      await sql`ALTER TABLE files_files ADD COLUMN is_listed INTEGER NOT NULL DEFAULT 1`.execute(
        db,
      );

      await sql`ALTER TABLE files_files ADD COLUMN thread_id TEXT`.execute(db);
      await sql`CREATE INDEX files_files_by_saved ON files_files (saved_seq)`.execute(db);
    },
  },
  {
    name: 'index-private-files',
    up: async (db) => {
      await sql`CREATE INDEX files_private_owner ON files_files (made_with_type, made_with_id)
        WHERE is_listed = 0`.execute(db);
    },
  },
  {
    name: 'distinguish-legacy-file-references',
    up: async (db) => {
      await sql`ALTER TABLE files_files ADD COLUMN has_legacy_reference INTEGER NOT NULL DEFAULT 0`.execute(
        db,
      );
    },
  },
  {
    name: 'record-file-source-thread',
    up: async (db) => {
      await sql`ALTER TABLE files_files ADD COLUMN made_in_thread_id TEXT`.execute(db);
    },
  },
];
