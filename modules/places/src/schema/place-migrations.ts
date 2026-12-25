import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

// One row for each place on the list. The place and its name stay sealed in their events, and the key
// is a digest, so the table names nobody.
export const PLACE_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-places',
    up: async (db) => {
      await sql`CREATE TABLE places_places (
        place_id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('site', 'address', 'mail-domain', 'number')),
        level TEXT NOT NULL CHECK (level IN ('known', 'blocked')),
        key TEXT NOT NULL UNIQUE,
        level_seq INTEGER NOT NULL,
        added_event_id TEXT NOT NULL,
        name_event_id TEXT,
        name_seq INTEGER NOT NULL,
        added_by TEXT NOT NULL CHECK (added_by IN ('you', 'card', 'proposal')),
        added_at_ms INTEGER NOT NULL) STRICT`.execute(db);
    },
  },
];
