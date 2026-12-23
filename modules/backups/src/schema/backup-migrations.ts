import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

// One row per set, rebuilt from the backups events. Why a set failed stays in its sealed event, named
// by event ID, because it holds words of the storage's own.
export const BACKUP_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-sets',
    up: async (db) => {
      await sql`CREATE TABLE backups_sets (
        set_id TEXT PRIMARY KEY,
        state TEXT NOT NULL CHECK (state IN ('asked', 'staged', 'published', 'failed', 'withdrawn')),
        set_number INTEGER,
        log_seq INTEGER,
        staged_at_ms INTEGER,
        received_at_ms INTEGER,
        received_event_id TEXT,
        check_outcome TEXT CHECK (check_outcome IN ('opens', 'broken', 'no-answer')),
        checked_at_ms INTEGER,
        checked_seq INTEGER) STRICT`.execute(db);

      await sql`CREATE INDEX backups_sets_number ON backups_sets (set_number)`.execute(db);
      await sql`CREATE INDEX backups_sets_state ON backups_sets (state, set_number)`.execute(db);
      await sql`CREATE INDEX backups_sets_checked ON backups_sets (checked_seq)`.execute(db);
    },
  },
];
