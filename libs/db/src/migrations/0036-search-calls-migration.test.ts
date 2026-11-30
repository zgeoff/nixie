import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { searchCallsMigration } from './0036-search-calls-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 36', () => {
  expect(nixieSchema.migrations.indexOf(searchCallsMigration) + 1).toBe(36);
});

test("it keeps one day's count of calls", async () => {
  const ctx = await setupTest();

  await sql`insert into search_calls (day, count) values ('2026-11-07', 3)`.execute(ctx.db);

  const rows = await sql`select * from search_calls`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([{ day: '2026-11-07', count: 3 }]);
});

test.each([
  ['a day that is not a date', 'Saturday', 1, 'day glob'],
  ['a count of zero', '2026-11-07', 0, 'count > 0'],
])('it refuses %s', async (_, day, count, check) => {
  const ctx = await setupTest();

  const settled = await Promise.allSettled([
    sql`insert into search_calls (day, count) values (${day}, ${count})`.execute(ctx.db),
  ]);

  expect(settled).toMatchObject([
    {
      status: 'rejected',
      reason: {
        message: expect.stringContaining(`CHECK constraint failed: ${check}`),
      },
    },
  ]);
});
