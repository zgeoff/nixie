import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';
import { LOCKS_MIGRATION } from '../lock/locks-projection.ts';

// Rebuilt from the vault's events. No row holds a value: a ref names a secret and opens none.
const ENTRIES_MIGRATION: Migration = {
  name: 'create-entries-and-groups',
  up: async (db) => {
    await sql`CREATE TABLE vault_entries (
      entry_id TEXT PRIMARY KEY,
      short_id TEXT,
      added_event_id TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL CHECK (kind IN ('card', 'password')),
      group_id TEXT NOT NULL,
      is_assistant_owned INTEGER NOT NULL,
      is_pending INTEGER NOT NULL,
      is_forgotten INTEGER NOT NULL,
      version INTEGER NOT NULL,
      refs TEXT NOT NULL,
      next_ref TEXT,
      overdue_at_ms INTEGER,
      seq INTEGER NOT NULL) STRICT`.execute(db);

    await sql`CREATE INDEX vault_entries_group ON vault_entries (group_id)`.execute(db);

    await sql`CREATE TABLE vault_entry_sites (
      entry_id TEXT NOT NULL,
      place INTEGER NOT NULL,
      site TEXT NOT NULL,
      PRIMARY KEY (entry_id, place)) STRICT`.execute(db);

    await sql`CREATE TABLE vault_groups (
      group_id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      is_default INTEGER NOT NULL) STRICT`.execute(db);

    await sql`CREATE TABLE vault_failed_fills (
      page_id TEXT PRIMARY KEY,
      file_id TEXT NOT NULL,
      seq INTEGER NOT NULL) STRICT`.execute(db);
  },
};

export const VAULT_MIGRATIONS: readonly Migration[] = [
  LOCKS_MIGRATION,
  ENTRIES_MIGRATION,
  {
    name: 'drop-page-file',
    up: (db) => db.schema.alterTable('vault_failed_fills').dropColumn('file_id').execute(),
  },
];
