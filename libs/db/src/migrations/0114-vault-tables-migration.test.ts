import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { vaultTablesMigration } from './0114-vault-tables-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: vaultTablesMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    upgrade: () => db.transaction().execute((tx) => vaultTablesMigration.up(tx)),
    readColumns: async (table: string) => {
      const columns = await sql`select name from pragma_table_info(${table})`.execute(db);

      const rows: unknown = columns.rows;

      return z
        .array(z.object({ name: z.string() }))
        .parse(rows)
        .map((column) => column.name);
    },
  };
}

test('it is the migration of version 114', () => {
  expect(nixieSchema.migrations.indexOf(vaultTablesMigration) + 1).toBe(114);
});

test('it creates the key marks table with a key and a time only', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const columns = await ctx.readColumns('vault_key_marks');

  expect(columns).toStrictEqual(['key_id', 'marked_at']);
});

test('it creates the group table', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const columns = await ctx.readColumns('vault_groups');

  expect(columns).toStrictEqual(['group_id', 'short_id', 'name', 'is_default', 'updated_sequence']);
});

test('it runs twice with no change', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();
  await ctx.upgrade();

  const columns = await ctx.readColumns('vault_entries');

  expect(columns).toHaveLength(15);
});
