import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { pushSubscriptionsMigration } from './0112-push-subscriptions-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: pushSubscriptionsMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    upgrade: () => db.transaction().execute((tx) => pushSubscriptionsMigration.up(tx)),
    readColumns: async () => {
      const columns = await sql`select name from pragma_table_info('push_subscriptions')`.execute(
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

test('it is the migration of version 112', () => {
  expect(nixieSchema.migrations.indexOf(pushSubscriptionsMigration) + 1).toBe(112);
});

test('it creates the table of push subscriptions', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const columns = await ctx.readColumns();

  expect(columns).toStrictEqual([
    'endpoint',
    'identity_id',
    'p256dh',
    'auth',
    'generation',
    'created_at',
  ]);
});

test('it runs twice with no change', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();
  await ctx.upgrade();

  const columns = await ctx.readColumns();

  expect(columns).toHaveLength(6);
});
