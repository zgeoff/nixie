import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { webFetchPagesMigration } from './0037-web-fetch-pages-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: webFetchPagesMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 37', () => {
  expect(nixieSchema.migrations.indexOf(webFetchPagesMigration) + 1).toBe(37);
});

test('it keeps each page when it runs again', async () => {
  const ctx = await setupTest();

  await ctx.db.transaction().execute((tx) => webFetchPagesMigration.up(tx));

  await sql`insert into web_fetch_pages (session_key, page_id, thread, url, status, content_type,
    is_truncated, blocked, parts, bytes, stored_at)
    values ('session-a', 'qx7f2m9kpa', 'conversation', 'https://harbour.test/ferries', 200,
      'text/html', 0, null, '["Ferries leave at nine."]', 23, 1767225600000)`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => webFetchPagesMigration.up(tx));

  const pages = await sql`select page_id from web_fetch_pages`.execute(ctx.db);

  expect(pages.rows).toStrictEqual([{ page_id: 'qx7f2m9kpa' }]);
});
