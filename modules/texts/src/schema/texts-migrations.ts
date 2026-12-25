import type { Migration } from '@heynixie/kernel';
import { sql } from 'kysely';

// Each number, sender and word stays sealed in its event, so the tables name nobody.
export const TEXTS_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-texts',
    up: async (db) => {
      await sql`CREATE TABLE texts_number (
        number_id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL,
        secret_ref TEXT NOT NULL,
        connected_by TEXT NOT NULL,
        since_seq INTEGER NOT NULL,
        starts_at_ms INTEGER NOT NULL,
        place_ms INTEGER NOT NULL) STRICT`.execute(db);

      await sql`CREATE TABLE texts_texts (
        text_id TEXT PRIMARY KEY,
        seq INTEGER NOT NULL,
        direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
        provider_id TEXT,
        at_ms INTEGER NOT NULL,
        number_id TEXT,
        event_id TEXT) STRICT`.execute(db);

      await sql`CREATE TABLE texts_open_sends (
        send_id TEXT PRIMARY KEY,
        action_id TEXT NOT NULL UNIQUE,
        digest TEXT NOT NULL) STRICT`.execute(db);

      await sql`CREATE INDEX texts_open_sends_digest ON texts_open_sends (digest)`.execute(db);
      await sql`CREATE INDEX texts_texts_provider ON texts_texts (provider_id)`.execute(db);
      await sql`CREATE INDEX texts_texts_time ON texts_texts (direction, at_ms, seq)`.execute(db);
    },
  },
];
