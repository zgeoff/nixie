import type { Migration } from '@heynixie/storage';
import { sql } from 'kysely';

// seq is the rowid. No log row is ever deleted, so a new event takes the highest seq plus one.
export const EVENT_LOG_SCHEMA: readonly Migration[] = [
  {
    name: 'create-log',
    up: async (db) => {
      await sql`CREATE TABLE events_log (
        seq INTEGER PRIMARY KEY,
        event_id TEXT NOT NULL UNIQUE,
        at_ms INTEGER NOT NULL,
        actor_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        subject_type TEXT NOT NULL,
        subject_id TEXT NOT NULL,
        clear TEXT NOT NULL,
        origin TEXT NOT NULL CHECK (origin IN ('native', 'imported')),
        key_id TEXT UNIQUE,
        payload BLOB,
        erased INTEGER NOT NULL CHECK (erased IN (0, 1)),
        erased_at_ms INTEGER,
        attachment_count INTEGER NOT NULL CHECK (attachment_count >= 0),
        CHECK (erased = 0 OR attachment_count = 0),
        CHECK ((erased = 0) = (key_id IS NOT NULL AND payload IS NOT NULL)),
        CHECK (erased = 1 OR erased_at_ms IS NULL)) STRICT`.execute(db);

      await sql`CREATE INDEX events_log_subject ON events_log (subject_type, subject_id)`.execute(
        db,
      );

      await sql`CREATE INDEX events_log_kind ON events_log (kind)`.execute(db);

      await sql`CREATE TABLE events_keys (key_id TEXT PRIMARY KEY, wrapped BLOB NOT NULL) STRICT`.execute(
        db,
      );

      await sql`CREATE TABLE events_key_check (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        sealed BLOB NOT NULL) STRICT`.execute(db);

      await sql`CREATE TABLE events_references (
        event_id TEXT NOT NULL,
        position INTEGER NOT NULL,
        role TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        PRIMARY KEY (event_id, position)) STRICT`.execute(db);

      await sql`CREATE INDEX events_references_target ON events_references (target_type, target_id, role)`.execute(
        db,
      );

      await sql`CREATE TABLE events_attachments (
        attachment_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        position INTEGER NOT NULL,
        size_bytes INTEGER NOT NULL,
        content BLOB NOT NULL,
        UNIQUE (event_id, position)) STRICT`.execute(db);

      await sql`CREATE TABLE events_derived (
        event_id TEXT NOT NULL,
        name TEXT NOT NULL,
        producer TEXT NOT NULL,
        content BLOB NOT NULL,
        PRIMARY KEY (event_id, name)) STRICT`.execute(db);

      await sql`CREATE TABLE events_short_ids (
        short_id TEXT PRIMARY KEY,
        subject_type TEXT NOT NULL,
        subject_id TEXT NOT NULL,
        UNIQUE (subject_type, subject_id)) STRICT`.execute(db);

      await sql`CREATE TABLE events_projections (
        owner TEXT NOT NULL,
        name TEXT NOT NULL,
        version TEXT NOT NULL,
        kinds TEXT NOT NULL,
        stale INTEGER NOT NULL CHECK (stale IN (0, 1)),
        PRIMARY KEY (owner, name)) STRICT`.execute(db);
    },
  },
  {
    // An event that no erasure record names was imported as already erased, so it keeps no reason.
    name: 'add-erased-why',
    up: async (db) => {
      await sql`ALTER TABLE events_log ADD COLUMN erased_why TEXT CHECK (
        erased_why IS NULL
        OR (erased = 1 AND erased_why IN ('forget', 'expiry', 'dropped')))`.execute(db);

      await sql`UPDATE events_log SET erased_why = (
        SELECT CASE record.actor_id WHEN 'system/kernel.result-expiry' THEN 'expiry' ELSE 'forget' END
        FROM events_references AS erasure
        JOIN events_log AS record ON record.event_id = erasure.event_id
        WHERE erasure.target_type = 'events.event'
          AND erasure.target_id = events_log.event_id
          AND erasure.role = 'erases'
          AND record.kind = 'events.erased'
        ORDER BY record.seq DESC
        LIMIT 1)
        WHERE erased = 1`.execute(db);

      await sql`CREATE TABLE events_last_forget (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        seq INTEGER NOT NULL) STRICT`.execute(db);

      await sql`INSERT INTO events_last_forget (id, seq)
        SELECT 1, COALESCE(MAX(seq), 0) FROM events_log
        WHERE kind = 'events.erased' AND actor_id <> 'system/kernel.result-expiry'`.execute(db);
    },
  },
  {
    name: 'drop-last-forget',
    up: async (db) => {
      await sql`DROP TABLE events_last_forget`.execute(db);
    },
  },
  {
    name: 'record-event-migrations',
    up: async (db) => {
      await sql`CREATE TABLE events_migrations (
        owner TEXT NOT NULL,
        position INTEGER NOT NULL,
        name TEXT NOT NULL,
        PRIMARY KEY (owner, position)) STRICT`.execute(db);
    },
  },
];
