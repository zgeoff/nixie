import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { actionTapHoldMigration } from './0117-action-tap-hold-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: actionTapHoldMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    upgrade: () => db.transaction().execute((tx) => actionTapHoldMigration.up(tx)),
    readColumn: async () => {
      const columns =
        await sql`select name, "notnull" as is_required, dflt_value from pragma_table_info('actions') where name = 'is_tap_held'`.execute(
          db,
        );

      const rows: unknown = columns.rows;

      return z
        .array(z.object({ name: z.string(), is_required: z.number(), dflt_value: z.string() }))
        .parse(rows);
    },
  };
}

test('it is the migration of version 117', () => {
  expect(nixieSchema.migrations.indexOf(actionTapHoldMigration) + 1).toBe(117);
});

test('it adds the tap hold column of an action, off by default', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const columns = await ctx.readColumn();

  expect(columns).toStrictEqual([{ name: 'is_tap_held', is_required: 1, dflt_value: '0' }]);
});

test('it runs again with no change', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();
  await ctx.upgrade();

  const columns = await ctx.readColumn();

  expect(columns).toHaveLength(1);
});
