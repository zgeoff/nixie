import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { callRangSequenceMigration } from './0121-call-rang-sequence-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: callRangSequenceMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    upgrade: () => db.transaction().execute((tx) => callRangSequenceMigration.up(tx)),
    readColumns: async () => {
      const columns = await readQueryRows(
        sql`select name from pragma_table_info('calls')`,
        db,
        z.object({ name: z.string() }),
      );

      return columns.map((column) => column.name);
    },
  };
}

test('it is the migration of version 121', () => {
  expect(nixieSchema.migrations.indexOf(callRangSequenceMigration) + 1).toBe(121);
});

test('it adds the ring sequence to the calls and keeps each call', async () => {
  const ctx = await setupTest();

  await sql`insert into calls (call_id, task_id, state, started_by, carrying_session, started_at, minutes, updated_sequence)
    values ('cm8r2t5wz1', 'task-2', 'ended', 'you', 'identity-3', 2000, 4, 9)`.execute(ctx.db);

  await ctx.upgrade();

  const calls = await sql`select call_id, rang_sequence from calls`.execute(ctx.db);

  expect(calls.rows).toStrictEqual([{ call_id: 'cm8r2t5wz1', rang_sequence: null }]);
});

test('it leaves the calls table as it is when it runs again', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();
  await ctx.upgrade();

  const columns = await ctx.readColumns();

  expect(columns.filter((column) => column === 'rang_sequence')).toStrictEqual(['rang_sequence']);
});
