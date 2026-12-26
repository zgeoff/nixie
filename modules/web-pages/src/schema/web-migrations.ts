import type { Migration } from '@heynixie/kernel';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export const WEB_MIGRATIONS: readonly Migration[] = [
  { name: 'create-pages', up: createPagesTable },
  { name: 'create-links', up: createLinksTable },
  { name: 'create-search-days', up: createSearchDaysTable },
  { name: 'drop-search-days', up: dropSearchDaysTable },
];

async function createPagesTable(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('web_pages')
    .addColumn('page_id', 'text', (column) => column.primaryKey())
    .addColumn('transcript_id', 'text', (column) => column.notNull())
    .addColumn('event_id', 'text', (column) => column.notNull().unique())
    .addColumn('seq', 'integer', (column) => column.notNull())
    .addColumn('stored_at_ms', 'integer', (column) => column.notNull())
    .addColumn('status', 'integer', (column) => column.notNull())
    .addColumn('content_type', 'text')
    .addColumn('bytes', 'integer', (column) => column.notNull().check(sql`bytes >= 0`))
    .addColumn('is_truncated', 'integer', (column) =>
      column.notNull().check(sql`is_truncated in (0, 1)`),
    )
    .addColumn('sent_key', 'text', (column) => column.notNull())
    .addColumn('final_key', 'text', (column) => column.notNull())
    .addColumn('is_dropped', 'integer', (column) =>
      column.notNull().check(sql`is_dropped in (0, 1)`),
    )
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createIndex('web_pages_transcript')
    .on('web_pages')
    .columns(['transcript_id', 'seq'])
    .execute();
}

// One row for each URL that a transcript showed. No two links ever share a number, so a number names
// one URL whoever asks, and none once its transcript ended.
async function createLinksTable(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('web_links')
    .addColumn('number', 'integer', (column) => column.primaryKey())
    .addColumn('transcript_id', 'text', (column) => column.notNull())
    .addColumn('links_id', 'text', (column) => column.notNull())
    .addColumn('event_id', 'text', (column) => column.notNull())
    .addColumn('place', 'integer', (column) => column.notNull())
    .addColumn('url_key', 'text', (column) => column.notNull())
    .addUniqueConstraint('web_links_url', ['transcript_id', 'url_key'])
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema.createIndex('web_links_subject').on('web_links').column('links_id').execute();

  await db.schema
    .createTable('web_last_link')
    .addColumn('id', 'integer', (column) => column.primaryKey().check(sql`id = 1`))
    .addColumn('number', 'integer', (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
}

async function createSearchDaysTable(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('web_search_days')
    .addColumn('date', 'text', (column) => column.primaryKey())
    .addColumn('count', 'integer', (column) => column.notNull().check(sql`count > 0`))
    .modifyEnd(sql`strict`)
    .execute();
}

async function dropSearchDaysTable(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('web_search_days').execute();
}
