import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { connectionTurnedOffMigration } from './0111-connection-turned-off-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: connectionTurnedOffMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    upgrade: () => db.transaction().execute((tx) => connectionTurnedOffMigration.up(tx)),
    readColumns: async () => {
      const columns = await sql`select name from pragma_table_info('connections')`.execute(db);

      const rows: unknown = columns.rows;

      return z
        .array(z.object({ name: z.string() }))
        .parse(rows)
        .map((column) => column.name);
    },
  };
}

test('it is the migration of version 111', () => {
  expect(nixieSchema.migrations.indexOf(connectionTurnedOffMigration) + 1).toBe(111);
});

test('it adds the turned_off_at column', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const columns = await ctx.readColumns();

  expect(columns).toContain('turned_off_at');
});

test('it runs twice with no change', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();
  await ctx.upgrade();

  const columns = await ctx.readColumns();

  expect(columns.filter((name) => name === 'turned_off_at')).toHaveLength(1);
});
