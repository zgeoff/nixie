import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { spendProvidersMigration } from './0095-spend-providers-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 95', () => {
  expect(nixieSchema.migrations.indexOf(spendProvidersMigration) + 1).toBe(95);
});

test.each([
  [
    'spend_provider_stops',
    [
      'provider_id',
      'period',
      'limit_amount',
      'spent_amount',
      'at',
      'resets_at',
      'routes',
      'updated_sequence',
    ],
  ],
  ['spend_provider_holds', ['task_id', 'provider_id', 'updated_sequence']],
  [
    'spend_provider_raises',
    ['provider_id', 'start', 'dollars', 'raised_by', 'at', 'updated_sequence'],
  ],
])('it creates the table %s', async (table, names) => {
  const ctx = await setupTest();

  const columns = await sql`
    select name from pragma_table_info(${table}) order by cid`.execute(ctx.db);

  expect(columns.rows).toStrictEqual(names.map((name) => ({ name })));
});
