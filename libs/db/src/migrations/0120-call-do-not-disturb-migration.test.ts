import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { callDoNotDisturbMigration } from './0120-call-do-not-disturb-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: callDoNotDisturbMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    upgrade: () => db.transaction().execute((tx) => callDoNotDisturbMigration.up(tx)),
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

test('it is the migration of version 120', () => {
  expect(nixieSchema.migrations.indexOf(callDoNotDisturbMigration) + 1).toBe(120);
});

test('it creates the do-not-disturb table with its columns', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const columns = await ctx.readColumns('call_do_not_disturb');

  expect(columns).toStrictEqual(['id', 'is_on', 'updated_sequence']);
});

test('it adds the answer time to the calls and keeps each call', async () => {
  const ctx = await setupTest();

  await sql`insert into calls (call_id, task_id, state, started_by, carrying_session, started_at, minutes, updated_sequence)
    values ('cl4k7m2xq9', 'task-1', 'connecting', 'you', 'identity-1', 1000, 0, 5)`.execute(ctx.db);

  await ctx.upgrade();

  const calls = await sql`select call_id, answered_at from calls`.execute(ctx.db);

  expect(calls.rows).toStrictEqual([{ call_id: 'cl4k7m2xq9', answered_at: null }]);
});

test('it refuses a second row of the do-not-disturb setting', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  await sql`insert into call_do_not_disturb (id, is_on, updated_sequence) values (1, 1, 5)`.execute(
    ctx.db,
  );

  const [second] = await Promise.allSettled([
    sql`insert into call_do_not_disturb (id, is_on, updated_sequence) values (2, 0, 6)`.execute(
      ctx.db,
    ),
  ]);

  expect(second.status).toBe('rejected');
});

test('it leaves the tables as they are when it runs again', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();
  await ctx.upgrade();

  const columns = await ctx.readColumns('calls');

  expect(columns.filter((column) => column === 'answered_at')).toStrictEqual(['answered_at']);
});
