import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { runMigrations } from '../migration/run-migrations';
import { nixieSchema } from '../schema/nixie-schema';
import { SchemaTooNewError } from '../schema/schema-too-new-error';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { expiredKeysMigration } from './0103-expired-keys-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: expiredKeysMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    migrate: () => db.transaction().execute((tx) => expiredKeysMigration.up(tx)),
    upgrade: () => runMigrations(db, { schema: nixieSchema, copyDir: testDB.directory }),
    startPreviousRelease: () =>
      runMigrations(db, {
        schema: { migrations: nixieSchema.migrations.slice(0, 102), oldestReader: 0 },
        copyDir: testDB.directory,
      }),
  };
}

test('it registers as migration 103, which the release before cannot read', () => {
  expect(nixieSchema.migrations.indexOf(expiredKeysMigration) + 1).toBe(103);
  expect(nixieSchema.oldestReader).toBeGreaterThanOrEqual(103);
});

test('it refuses to open the upgraded database to the release before it', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const run = ctx.startPreviousRelease();

  await Promise.allSettled([run]);

  expect(run).rejects.toBeInstanceOf(SchemaTooNewError);
});

test('it creates the table of keys that an expiry named', async () => {
  const ctx = await setupTest();

  await ctx.migrate();

  const columns = await sql`select name from pragma_table_info('expired_keys')
    order by cid`.execute(ctx.db);

  const names = z.array(z.object({ name: z.string() })).parse(columns.rows);

  expect(names).toStrictEqual([{ name: 'key_id' }, { name: 'started_sequence' }]);
});
