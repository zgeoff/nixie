import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { callsMigration } from './0088-calls-migration';

async function setupTest() {
  const next = nixieSchema.migrations[nixieSchema.migrations.indexOf(callsMigration) + 1];

  invariant(next, 'a later migration exists');

  const testDB = await createMigrationTestDB({ before: next });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 88', () => {
  expect(nixieSchema.migrations.indexOf(callsMigration) + 1).toBe(88);
});

test('it creates the table of calls', async () => {
  const ctx = await setupTest();

  const columns = await sql`
    select name from pragma_table_info('calls') order by cid`.execute(ctx.db);

  expect(columns.rows).toStrictEqual([
    { name: 'call_id' },
    { name: 'task_id' },
    { name: 'state' },
    { name: 'started_by' },
    { name: 'carrying_session' },
    { name: 'started_at' },
    { name: 'connected_at' },
    { name: 'ended_at' },
    { name: 'ended_by' },
    { name: 'minutes' },
    { name: 'updated_sequence' },
  ]);
});

test('it keeps each call when it runs again', async () => {
  const ctx = await setupTest();

  await sql`insert into calls (call_id, task_id, state, started_by, carrying_session, started_at, minutes, updated_sequence)
    values ('cl4k7m2xq9', 'task-1', 'connecting', 'you', 'identity-1', 1000, 0, 5)`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => callsMigration.up(tx));

  const calls = await sql`select call_id from calls`.execute(ctx.db);

  expect(calls.rows).toStrictEqual([{ call_id: 'cl4k7m2xq9' }]);
});
