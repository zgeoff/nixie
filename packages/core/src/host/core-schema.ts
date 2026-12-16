import type { Schema } from '../types.ts';

// core_holds is a projection of core.held and core.settled events. The installation and its actors
// are written once, by install or by an import.
export const CORE_SCHEMA: Schema = {
  owner: 'core',
  revisions: [
    {
      name: 'create-core',
      statements: [
        `CREATE TABLE core_installation (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          installation_id TEXT NOT NULL UNIQUE,
          created_at_ms INTEGER NOT NULL,
          activated_at_ms INTEGER,
          source_fingerprint TEXT,
          import_counts TEXT)`,
        `CREATE TABLE core_actors (
          actor_id TEXT PRIMARY KEY,
          role TEXT NOT NULL,
          created_at_ms INTEGER NOT NULL)`,
        `CREATE TABLE core_holds (
          hold_id TEXT PRIMARY KEY,
          held_event_id TEXT NOT NULL UNIQUE,
          actor_id TEXT NOT NULL,
          actor_role TEXT NOT NULL,
          operation TEXT NOT NULL,
          reason TEXT NOT NULL,
          at_ms INTEGER NOT NULL,
          verdict TEXT CHECK (verdict IN ('approve', 'reject')),
          outcome TEXT,
          settled_by TEXT,
          settled_at_ms INTEGER,
          CHECK ((verdict IS NULL) = (settled_by IS NULL)))`,
        'CREATE INDEX core_holds_pending ON core_holds (at_ms) WHERE verdict IS NULL',
      ],
    },
  ],
};
