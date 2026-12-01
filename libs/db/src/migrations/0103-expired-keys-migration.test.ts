import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { expiredKeysMigration } from './0103-expired-keys-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: expiredKeysMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    migrate: () => db.transaction().execute((tx) => expiredKeysMigration.up(tx)),
  };
}

test('it registers as migration 103, which the release before cannot read', () => {
  expect(nixieSchema.migrations.indexOf(expiredKeysMigration) + 1).toBe(103);
  expect(nixieSchema.oldestReader).toBeGreaterThanOrEqual(103);
});

test('it creates the table of keys that an expiry named', async () => {
  const ctx = await setupTest();

  await ctx.migrate();

  const columns = await sql`select name from pragma_table_info('expired_keys')
    order by cid`.execute(ctx.db);

  const names = z.array(z.object({ name: z.string() })).parse(columns.rows);

  expect(names).toStrictEqual([{ name: 'key_id' }, { name: 'started_sequence' }]);
});
