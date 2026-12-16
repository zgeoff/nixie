import type { Schema } from '@heynixie/core';

// Released revisions never change. Add a new revision for each change. The tables hold no title,
// body, tag or reason: those stay in the sealed events, which a read opens by event ID.
export const NOTEBOOK_SCHEMA: Schema = {
  owner: 'notebook',
  revisions: [
    {
      name: 'create-notes',
      statements: [
        `CREATE TABLE notebook_notes (
          note_id TEXT PRIMARY KEY,
          short_id TEXT UNIQUE,
          state TEXT NOT NULL CHECK (state IN ('active', 'retired', 'forgotten')),
          version INTEGER NOT NULL,
          content_event_id TEXT,
          is_private INTEGER NOT NULL CHECK (is_private IN (0, 1)),
          created_at_ms INTEGER NOT NULL,
          edited_at_ms INTEGER NOT NULL,
          retired_at_ms INTEGER,
          forgotten_at_ms INTEGER
        ) STRICT`,
        `CREATE INDEX notebook_notes_listing
          ON notebook_notes (state, edited_at_ms DESC, note_id)`,
        'CREATE INDEX notebook_notes_edited ON notebook_notes (edited_at_ms DESC, note_id)',
        `CREATE TABLE notebook_versions (
          note_id TEXT NOT NULL,
          version INTEGER NOT NULL,
          event_id TEXT NOT NULL UNIQUE,
          at_ms INTEGER NOT NULL,
          actor_id TEXT NOT NULL,
          is_private INTEGER NOT NULL CHECK (is_private IN (0, 1)),
          copied_from TEXT,
          PRIMARY KEY (note_id, version)
        ) STRICT`,
        `CREATE TABLE notebook_links (
          link_id TEXT PRIMARY KEY,
          from_note_id TEXT NOT NULL,
          target_kind TEXT NOT NULL CHECK (target_kind IN ('note', 'event')),
          target_id TEXT NOT NULL,
          type TEXT NOT NULL,
          at_ms INTEGER NOT NULL,
          copied_from TEXT,
          target_note_id TEXT
        ) STRICT`,
        'CREATE INDEX notebook_links_from ON notebook_links (from_note_id)',
        'CREATE INDEX notebook_links_target ON notebook_links (target_kind, target_id)',
        'CREATE INDEX notebook_links_target_note ON notebook_links (target_note_id)',
        `CREATE TABLE notebook_note_events (
          event_id TEXT PRIMARY KEY,
          note_id TEXT NOT NULL
        ) STRICT`,
        `CREATE TABLE notebook_copies (
          event_id TEXT NOT NULL,
          note_id TEXT NOT NULL,
          copied_from TEXT NOT NULL,
          PRIMARY KEY (event_id, copied_from)
        ) STRICT`,
        'CREATE INDEX notebook_copies_note ON notebook_copies (note_id)',
        'CREATE INDEX notebook_copies_source ON notebook_copies (copied_from)',
      ],
    },
  ],
};
