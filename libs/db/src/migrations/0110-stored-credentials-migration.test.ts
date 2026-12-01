import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { storedCredentialsMigration } from './0110-stored-credentials-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: storedCredentialsMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    upgrade: () => db.transaction().execute((tx) => storedCredentialsMigration.up(tx)),
    readColumns: async () => {
      const columns = await sql`select name from pragma_table_info('stored_credentials')`.execute(
        db,
      );

      const rows: unknown = columns.rows;

      return z
        .array(z.object({ name: z.string() }))
        .parse(rows)
        .map((column) => column.name);
    },
  };
}

test('it is the migration of version 110', () => {
  expect(nixieSchema.migrations.indexOf(storedCredentialsMigration) + 1).toBe(110);
});

test('it creates the table of stored credentials', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const columns = await ctx.readColumns();

  expect(columns).toStrictEqual(['name', 'key_id', 'value_sealed', 'fingerprint', 'updated_at']);
});

test('it runs twice with no change', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();
  await ctx.upgrade();

  const columns = await ctx.readColumns();

  expect(columns).toHaveLength(5);
});
