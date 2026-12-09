import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { walletInsideLimitsMigration } from './0122-wallet-inside-limits-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: walletInsideLimitsMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    upgrade: () => db.transaction().execute((tx) => walletInsideLimitsMigration.up(tx)),
    readColumns: async (table: string) => {
      const columns = await readQueryRows(
        sql`select name from pragma_table_info(${table})`,
        db,
        z.object({ name: z.string() }),
      );

      return columns.map((column) => column.name);
    },
    writePurchase: (purchase: string, approval: string) =>
      sql`insert into wallet_purchases (purchase, action_id, attempt, record_sequence, recorded_at,
        amount_micros, currency, page_total_micros, charged_micros, rate, merchant, approval, card,
        repeats, cancelled_at, updated_sequence)
        values (${purchase}, 'action-1', 1, 7, 2000, 8000000, 'USD', 8000000, 8000000, null,
        'shop.example', ${approval}, 'fp-1', null, null, 7)`.execute(db),
  };
}

test('it is the migration of version 122', () => {
  expect(nixieSchema.migrations.indexOf(walletInsideLimitsMigration) + 1).toBe(122);
});

test('it drops the card limit columns of the vault entries and the wallet budgets', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const entryColumns = await ctx.readColumns('vault_entries');
  const budgetColumns = await ctx.readColumns('wallet_budgets');

  expect(
    entryColumns.filter((name) => ['frame_origins', 'currency', 'budget'].includes(name)),
  ).toStrictEqual([]);

  expect(budgetColumns).toStrictEqual([]);
});

test('it keeps each purchase and says what allowed it', async () => {
  const ctx = await setupTest();

  await ctx.writePurchase('p-lift', 'lift');
  await ctx.writePurchase('p-approved', 'action-9');
  await ctx.upgrade();

  const rows = await sql`select purchase, status, charged_micros, allowed_by_kind, allowed_by_ref
    from wallet_purchases order by purchase`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([
    {
      purchase: 'p-approved',
      status: 'paid',
      charged_micros: 8_000_000,
      allowed_by_kind: 'approval',
      allowed_by_ref: 'action-9',
    },
    {
      purchase: 'p-lift',
      status: 'paid',
      charged_micros: 8_000_000,
      allowed_by_kind: 'lift',
      allowed_by_ref: null,
    },
  ]);
});

test('it takes a purchase with no charge in dollars', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  await sql`insert into wallet_purchases (purchase, action_id, attempt, record_sequence,
    recorded_at, amount_micros, currency, charged_micros, merchant, status, allowed_by_kind, card,
    updated_sequence) values ('p-1', 'a-1', 1, 3, 1000, 5000000, 'NZD', null, 'shop.example', 'paid',
    'rule', 'fp-1', 3)`.execute(ctx.db);

  const rows = await sql`select charged_micros from wallet_purchases`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([{ charged_micros: null }]);
});

test('it runs again with no change', async () => {
  const ctx = await setupTest();

  await ctx.writePurchase('p-lift', 'lift');
  await ctx.upgrade();
  await ctx.upgrade();

  const rows = await sql`select purchase from wallet_purchases`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([{ purchase: 'p-lift' }]);
});
