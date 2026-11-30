import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { webFetchLinksMigration } from './0022-web-fetch-links-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: webFetchLinksMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 22', () => {
  expect(nixieSchema.migrations.indexOf(webFetchLinksMigration) + 1).toBe(22);
});

test('it keeps the rows of a database it upgrades, and stores a link', async () => {
  const ctx = await setupTest();

  await sql`insert into skill_versions (skill_hash, name, frontmatter, files)
    values ('skill-a', 'tide-tables', '{}', '{"SKILL.md":"# Tides"}')`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => webFetchLinksMigration.up(tx));

  await sql`insert into web_fetch_links (session_key, number, url, thread)
    values ('session-a', 1, 'https://harbour.test/ferries', 'conversation')`.execute(ctx.db);

  const skills = await sql`select skill_hash from skill_versions`.execute(ctx.db);
  const links = await sql`select * from web_fetch_links`.execute(ctx.db);

  expect(skills.rows).toStrictEqual([{ skill_hash: 'skill-a' }]);

  expect(links.rows).toStrictEqual([
    {
      session_key: 'session-a',
      number: 1,
      url: 'https://harbour.test/ferries',
      thread: 'conversation',
    },
  ]);
});

test('it keeps each link when it runs again', async () => {
  const ctx = await setupTest();

  await ctx.db.transaction().execute((tx) => webFetchLinksMigration.up(tx));

  await sql`insert into web_fetch_links (session_key, number, url, thread)
    values ('session-a', 1, 'https://harbour.test/ferries', 'conversation')`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => webFetchLinksMigration.up(tx));

  const links = await sql`select number, url from web_fetch_links`.execute(ctx.db);

  expect(links.rows).toStrictEqual([{ number: 1, url: 'https://harbour.test/ferries' }]);
});

test('it refuses a second number for one URL in a session', async () => {
  const ctx = await setupTest();

  await ctx.db.transaction().execute((tx) => webFetchLinksMigration.up(tx));

  await sql`insert into web_fetch_links (session_key, number, url, thread)
    values ('session-a', 1, 'https://harbour.test/ferries', 'conversation')`.execute(ctx.db);

  const settled = await Promise.allSettled([
    sql`insert into web_fetch_links (session_key, number, url, thread)
    values ('session-a', 2, 'https://harbour.test/ferries', 'conversation')`.execute(ctx.db),
  ]);

  expect(settled).toMatchObject([{ status: 'rejected', reason: expect.any(Error) }]);
});
