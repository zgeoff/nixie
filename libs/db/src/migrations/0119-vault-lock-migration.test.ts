import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { vaultLockMigration } from './0119-vault-lock-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: vaultLockMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    upgrade: () => db.transaction().execute((tx) => vaultLockMigration.up(tx)),
    readColumns: async (table: string) => {
      const columns = await readQueryRows(
        sql`select name from pragma_table_info(${table})`,
        db,
        z.object({ name: z.string() }),
      );

      return columns.map((column) => column.name);
    },
  };
}

test('it is the migration of version 119', () => {
  expect(nixieSchema.migrations.indexOf(vaultLockMigration) + 1).toBe(119);
});

test.each([
  { table: 'vault_lock', columns: ['id', 'salt', 'public_key', 'recovery_key_id'] },
  { table: 'vault_lock_copies', columns: ['credential_id', 'key_id'] },
])('it creates the table $table with its columns', async (expected) => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const columns = await ctx.readColumns(expected.table);

  expect(columns).toStrictEqual([...expected.columns]);
});

test('it adds the entry key column to the vault entries', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const columns = await ctx.readColumns('vault_entries');

  expect(columns).toContain('entry_key_id');
});

test('it refuses a second row of the vault lock', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();
  await sql`insert into vault_lock (id, salt) values (1, x'00')`.execute(ctx.db);

  const [second] = await Promise.allSettled([
    sql`insert into vault_lock (id, salt) values (2, x'00')`.execute(ctx.db),
  ]);

  expect(second.status).toBe('rejected');
});

test('it leaves the tables as they are when it runs again', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();
  await ctx.upgrade();

  const columns = await ctx.readColumns('vault_lock');

  expect(columns).toStrictEqual(['id', 'salt', 'public_key', 'recovery_key_id']);
});
