import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { walletTablesMigration } from './0118-wallet-tables-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: walletTablesMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  const readNames = async (query: ReturnType<typeof sql<unknown>>) => {
    const result = await query.execute(db);

    const rows: unknown = result.rows;

    return z
      .array(z.object({ name: z.string() }))
      .parse(rows)
      .map((row) => row.name);
  };

  return {
    upgrade: () => db.transaction().execute((tx) => walletTablesMigration.up(tx)),
    readEntryColumns: () => readNames(sql`select name from pragma_table_info('vault_entries')`),
    readWalletTables: () =>
      readNames(sql`select name from sqlite_master where name like 'wallet_%' and type = 'table'`),
  };
}

test('it is the migration of version 118', () => {
  expect(nixieSchema.migrations.indexOf(walletTablesMigration) + 1).toBe(118);
});

test('it adds the card columns to the vault entries', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const columns = await ctx.readEntryColumns();

  expect(columns).toIncludeAllMembers(['fingerprint', 'frame_origins', 'currency', 'budget']);
});

test('it creates the budget and purchase tables', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const tables = await ctx.readWalletTables();

  expect(tables.toSorted()).toStrictEqual(['wallet_budgets', 'wallet_purchases']);
});

test('it runs again with no change', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();
  await ctx.upgrade();

  const columns = await ctx.readEntryColumns();

  expect(columns.filter((name) => name === 'fingerprint')).toHaveLength(1);
});
