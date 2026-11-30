import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { taskWaitsMigration } from './0106-task-waits-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: taskWaitsMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    upgrade: () => db.transaction().execute((tx) => taskWaitsMigration.up(tx)),
  };
}

test('it is the migration of version 106', () => {
  expect(nixieSchema.migrations.indexOf(taskWaitsMigration) + 1).toBe(106);
});

test('it adds the waits table to a database of the release before, empty', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const rows = await sql`select count(*) as total from task_waits`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([{ total: 0 }]);
});
