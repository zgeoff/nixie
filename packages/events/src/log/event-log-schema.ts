import type { Schema } from '@heynixie/storage';

// seq is the rowid. No log row is ever deleted, so a new event takes the highest seq plus one.
export const EVENT_LOG_SCHEMA: Schema = {
  owner: 'events',
  revisions: [
    {
      name: 'create-log',
      statements: [
        `CREATE TABLE events_log (
          seq INTEGER PRIMARY KEY,
          event_id TEXT NOT NULL UNIQUE,
          at_ms INTEGER NOT NULL,
          actor_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          subject_type TEXT NOT NULL,
          subject_id TEXT NOT NULL,
          open TEXT,
          origin TEXT NOT NULL CHECK (origin IN ('native', 'imported')),
          key_id TEXT UNIQUE,
          payload BLOB,
          erased INTEGER NOT NULL CHECK (erased IN (0, 1)),
          erased_at_ms INTEGER,
          attachment_count INTEGER NOT NULL CHECK (attachment_count >= 0),
          CHECK (erased = 0 OR attachment_count = 0),
          CHECK ((erased = 0) = (key_id IS NOT NULL AND payload IS NOT NULL)),
          CHECK (erased = 1 OR erased_at_ms IS NULL))`,
        'CREATE INDEX events_log_subject ON events_log (subject_type, subject_id)',
        'CREATE INDEX events_log_kind ON events_log (kind)',
        `CREATE TABLE events_keys (
          key_id TEXT PRIMARY KEY,
          wrapped BLOB NOT NULL)`,
        `CREATE TABLE events_key_check (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          sealed BLOB NOT NULL)`,
        `CREATE TABLE events_references (
          event_id TEXT NOT NULL,
          position INTEGER NOT NULL,
          role TEXT NOT NULL,
          target_type TEXT NOT NULL,
          target_id TEXT NOT NULL,
          PRIMARY KEY (event_id, position))`,
        'CREATE INDEX events_references_target ON events_references (target_type, target_id, role)',
        `CREATE TABLE events_attachments (
          attachment_id TEXT PRIMARY KEY,
          event_id TEXT NOT NULL,
          position INTEGER NOT NULL,
          size_bytes INTEGER NOT NULL,
          content BLOB NOT NULL,
          UNIQUE (event_id, position))`,
        `CREATE TABLE events_projections (
          owner TEXT NOT NULL,
          name TEXT NOT NULL,
          version TEXT NOT NULL,
          kinds TEXT NOT NULL,
          stale INTEGER NOT NULL CHECK (stale IN (0, 1)),
          PRIMARY KEY (owner, name))`,
      ],
    },
  ],
};
