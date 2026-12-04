import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { lockedWrappersMigration } from './0116-locked-wrappers-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: lockedWrappersMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    upgrade: () => db.transaction().execute((tx) => lockedWrappersMigration.up(tx)),
    readColumns: async () => {
      const columns = await sql`select name from pragma_table_info('locked_wrappers')`.execute(db);

      const rows: unknown = columns.rows;

      return z
        .array(z.object({ name: z.string() }))
        .parse(rows)
        .map((column) => column.name);
    },
  };
}

test('it is the migration of version 116', () => {
  expect(nixieSchema.migrations.indexOf(lockedWrappersMigration) + 1).toBe(116);
});

test('it creates the wrappers table with the columns of a wrapper', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const columns = await ctx.readColumns();

  expect(columns).toStrictEqual(['entry_id', 'credential_id', 'key_id', 'salt']);
});
