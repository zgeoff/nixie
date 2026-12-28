import type { Migration } from '@heynixie/kernel';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';

// The tables hold no words: a prompt and a name stay in sealed events.
export const IMAGES_MIGRATIONS: readonly Migration[] = [
  { name: 'create-images', up: createImagesTables },
  { name: 'cache-image-catalogues', up: createCatalogues },
  {
    name: 'drop-image-sources',
    up: async (db) => {
      await db.schema.dropTable('images_sources').execute();
    },
  },
];

async function createImagesTables(db: Kysely<unknown>): Promise<void> {
  await sql`CREATE TABLE images_images (
    image_id TEXT PRIMARY KEY,
    seq INTEGER NOT NULL UNIQUE,
    origin TEXT NOT NULL CHECK (origin IN ('drawn', 'imported')),
    file_id TEXT NOT NULL UNIQUE,
    from_image_id TEXT,
    size TEXT NOT NULL,
    has_photo INTEGER NOT NULL CHECK (has_photo IN (0, 1)),
    is_pinned INTEGER NOT NULL CHECK (is_pinned IN (0, 1)),
    is_forgotten INTEGER NOT NULL CHECK (is_forgotten IN (0, 1)),
    made_at_ms INTEGER NOT NULL,
    event_id TEXT NOT NULL UNIQUE,
    name_event_id TEXT) STRICT`.execute(db);

  await sql`CREATE INDEX images_images_from ON images_images (from_image_id)`.execute(db);

  await sql`CREATE TABLE images_sources (
    image_id TEXT NOT NULL,
    source_type TEXT NOT NULL,
    source_id TEXT NOT NULL,
    PRIMARY KEY (image_id, source_type, source_id)) STRICT`.execute(db);

  await sql`CREATE TABLE images_keys (
    provider TEXT PRIMARY KEY,
    subject_id TEXT NOT NULL,
    ref TEXT NOT NULL) STRICT`.execute(db);
}

async function createCatalogues(db: Kysely<unknown>): Promise<void> {
  await sql`CREATE TABLE images_catalogues (provider TEXT PRIMARY KEY, models TEXT, connected_event TEXT) STRICT`.execute(
    db,
  );
}
