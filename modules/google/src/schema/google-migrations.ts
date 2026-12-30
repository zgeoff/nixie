import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

export const GOOGLE_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-google',
    up: async (db) => {
      await sql`CREATE TABLE google_clients (
        subject_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        secret_ref TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE TABLE google_sign_ins (
        sign_in TEXT PRIMARY KEY,
        action_id TEXT NOT NULL,
        expires_at_ms INTEGER NOT NULL) STRICT`.execute(db);

      await sql`CREATE TABLE google_accounts (
        account_id TEXT PRIMARY KEY,
        event_id TEXT,
        sign_in_ref TEXT NOT NULL,
        identity_digest TEXT NOT NULL,
        action_id TEXT,
        scopes TEXT NOT NULL,
        ends_at_ms INTEGER,
        since_seq INTEGER NOT NULL,
        signed_in_seq INTEGER NOT NULL,
        is_off INTEGER NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('working', 'failing', 'ended')),
        why TEXT,
        broken_since_ms INTEGER,
        failed_calls INTEGER NOT NULL,
        last_worked_at_ms INTEGER,
        checked TEXT,
        checked_at_ms INTEGER) STRICT`.execute(db);

      await sql`CREATE TABLE google_told_runs (
        run_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        is_broken INTEGER NOT NULL,
        at_ms INTEGER NOT NULL,
        PRIMARY KEY (account_id, run_id)) STRICT`.execute(db);

      await sql`CREATE TABLE google_items (
        item_id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        account_id TEXT NOT NULL,
        digest TEXT NOT NULL,
        version TEXT NOT NULL,
        seq INTEGER NOT NULL,
        event_id TEXT,
        shown_at_ms INTEGER NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX google_items_digest ON google_items (digest, seq)`.execute(db);
      await sql`CREATE INDEX google_items_shown ON google_items (shown_at_ms)`.execute(db);

      await sql`CREATE TABLE google_sent (
        message_id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        thread_digest TEXT,
        event_id TEXT,
        seq INTEGER NOT NULL,
        is_read INTEGER NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX google_sent_thread ON google_sent (thread_digest)`.execute(db);

      await sql`CREATE TABLE google_places (
        account_id TEXT PRIMARY KEY,
        place TEXT NOT NULL,
        polled_at_ms INTEGER NOT NULL) STRICT`.execute(db);
    },
  },
  {
    name: 'add-connected-time',
    up: async (db) => {
      await sql`ALTER TABLE google_accounts
        ADD COLUMN connected_at_ms INTEGER NOT NULL DEFAULT 0`.execute(db);
    },
  },
  {
    name: 'drop-told-runs',
    up: async (db) => {
      await db.schema.dropTable('google_told_runs').execute();
    },
  },
];
