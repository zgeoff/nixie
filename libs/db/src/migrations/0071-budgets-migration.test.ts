import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { budgetsMigration } from './0071-budgets-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: budgetsMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  await testDB.db.transaction().execute((tx) => budgetsMigration.up(tx));

  return { db: testDB.db };
}

test('it is the migration of version 71, and it is not the oldest reader', () => {
  expect(nixieSchema.migrations.indexOf(budgetsMigration) + 1).toBe(71);
  expect(nixieSchema.oldestReader).not.toBe(71);
});

test('it creates the 3 budget tables empty', async () => {
  const ctx = await setupTest();

  const tables = await sql`select name from sqlite_master
    where type = 'table' and name like 'budget%' order by name`.execute(ctx.db);

  expect(tables.rows).toStrictEqual([
    { name: 'budget_charges' },
    { name: 'budget_ledger' },
    { name: 'budgets_in_force' },
  ]);
});

test('it refuses a charge of no money', async () => {
  const ctx = await setupTest();

  const insert = sql`insert into budget_charges
    (charge_id, budget_id, period_start, amount_micros, for_kind, for_id)
    values ('a', 'b', '2026-11-17', 0, 'action', 'x')`.execute(ctx.db);

  await Promise.allSettled([insert]);

  await expect(insert).rejects.toThrowWithMessage(Error, /CHECK constraint failed/u);
});
