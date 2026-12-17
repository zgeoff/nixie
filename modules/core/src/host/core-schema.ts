import type { Schema } from '../types.ts';

// core_holds and core_settlements are a projection of core.held and core.settled events. A hold
// is pending while it has a row in core_holds and none in core_settlements. The installation and its actors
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
          at_ms INTEGER NOT NULL)`,
        'CREATE INDEX core_holds_at ON core_holds (at_ms)',
        `CREATE TABLE core_settlements (
          hold_id TEXT PRIMARY KEY,
          operation TEXT NOT NULL,
          verdict TEXT NOT NULL CHECK (verdict IN ('approve', 'reject')),
          outcome TEXT NOT NULL,
          settled_by TEXT NOT NULL,
          settled_at_ms INTEGER NOT NULL)`,
      ],
    },
  ],
};
