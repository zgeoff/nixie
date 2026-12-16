import type { Schema } from '@heynixie/core';

// Released revisions never change. Add a new revision for each change. The tables hold no text,
// label, quote or vector: those stay in the sealed events, which a read opens by event ID.
export const MEMORY_SCHEMA: Schema = {
  owner: 'memory',
  revisions: [
    {
      name: 'create-items',
      statements: [
        `CREATE TABLE memory_items (
          item_id TEXT PRIMARY KEY,
          short_id TEXT NOT NULL UNIQUE,
          state TEXT NOT NULL CHECK (state IN ('active', 'retired', 'forgotten')),
          version INTEGER NOT NULL,
          content_event_id TEXT,
          subject TEXT CHECK (subject IN ('owner', 'shared', 'self')),
          provenance TEXT CHECK (provenance IN ('owner', 'untrusted')),
          is_pinned INTEGER NOT NULL CHECK (is_pinned IN (0, 1)),
          until_ms INTEGER,
          created_at_ms INTEGER NOT NULL,
          edited_at_ms INTEGER NOT NULL,
          retired_at_ms INTEGER,
          forgotten_at_ms INTEGER
        ) STRICT`,
        'CREATE INDEX memory_items_listing ON memory_items (state, edited_at_ms DESC, item_id)',
        'CREATE INDEX memory_items_until ON memory_items (state, until_ms)',
        `CREATE TABLE memory_versions (
          item_id TEXT NOT NULL,
          version INTEGER NOT NULL,
          event_id TEXT NOT NULL UNIQUE,
          at_ms INTEGER NOT NULL,
          actor_id TEXT NOT NULL,
          PRIMARY KEY (item_id, version)
        ) STRICT`,
        `CREATE TABLE memory_sources (
          item_id TEXT NOT NULL,
          version INTEGER NOT NULL,
          event_id TEXT NOT NULL,
          PRIMARY KEY (item_id, version, event_id)
        ) STRICT`,
        'CREATE INDEX memory_sources_event ON memory_sources (event_id)',
      ],
    },
    {
      name: 'create-changes',
      statements: [
        `CREATE TABLE memory_changes (
          event_id TEXT PRIMARY KEY,
          item_id TEXT NOT NULL,
          seq INTEGER NOT NULL,
          change TEXT NOT NULL
            CHECK (change IN ('remembered', 'edited', 'retired', 'restored', 'pinned', 'unpinned')),
          version INTEGER NOT NULL,
          at_ms INTEGER NOT NULL,
          actor_id TEXT NOT NULL,
          provenance TEXT CHECK (provenance IN ('owner', 'untrusted')),
          is_notice INTEGER NOT NULL CHECK (is_notice IN (0, 1)),
          undoes_event_id TEXT
        ) STRICT`,
        'CREATE INDEX memory_changes_item ON memory_changes (item_id, seq)',
        'CREATE INDEX memory_changes_notices ON memory_changes (is_notice, seq)',
        'CREATE INDEX memory_changes_undoes ON memory_changes (undoes_event_id)',
      ],
    },
  ],
};
