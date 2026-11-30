import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { spendRoutesMigration } from './0090-spend-routes-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 90', () => {
  expect(nixieSchema.migrations.indexOf(spendRoutesMigration) + 1).toBe(90);
});

test.each([
  [
    'spend_route_stops',
    ['route_id', 'period', 'limit_amount', 'spent_amount', 'at', 'resets_at', 'updated_sequence'],
  ],
  ['spend_route_holds', ['task_id', 'route_id', 'updated_sequence']],
  ['spend_route_raises', ['route_id', 'start', 'dollars', 'raised_by', 'at', 'updated_sequence']],
])('it creates the table %s', async (table, names) => {
  const ctx = await setupTest();

  const columns = await sql`
    select name from pragma_table_info(${table}) order by cid`.execute(ctx.db);

  expect(columns.rows).toStrictEqual(names.map((name) => ({ name })));
});
