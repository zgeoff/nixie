import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { webFetchFetchURLMigration } from './0049-web-fetch-fetch-url-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 49', () => {
  expect(nixieSchema.migrations.indexOf(webFetchFetchURLMigration) + 1).toBe(49);
});

test('it reads the sent URL of a page stored before the migration as null', async () => {
  const ctx = await setupTest();

  await sql`insert into web_fetch_pages (session_key, page_id, thread, url, status, content_type,
    is_truncated, blocked, parts, bytes, stored_at)
    values ('session-a', 'qx7f2m9kpa', 'conversation', 'https://harbour.test/ferries', 200,
      'text/html', 0, null, '["Ferries leave at nine."]', 23, 1767225600000)`.execute(ctx.db);

  const stored = await sql`select fetch_url from web_fetch_pages`.execute(ctx.db);

  expect(stored.rows).toStrictEqual([{ fetch_url: null }]);
});
