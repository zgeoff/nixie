import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { taskRoutesMigration } from './0030-task-routes-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: taskRoutesMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 30', () => {
  expect(nixieSchema.migrations.indexOf(taskRoutesMigration) + 1).toBe(30);
});

test('it keeps each task of a database it upgrades, started by nobody in no step', async () => {
  const ctx = await setupTest();

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
    values (1, 1767225600000, 'task.created', 'snapshot-a', '{}')`.execute(ctx.db);

  await sql`insert into tasks (task_id, is_conversation, state, read_cursor, last_inbox_sequence,
    committed_steps, step_errors, claimable_at, created_sequence, updated_sequence)
    values ('conversation', 1, 'waiting', 1, 1, 3, 0, 0, 1, 1)`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => taskRoutesMigration.up(tx));

  const rows =
    await sql`select task_id, state, committed_steps, started_by, start_step from tasks`.execute(
      ctx.db,
    );

  expect(rows.rows).toStrictEqual([
    {
      task_id: 'conversation',
      state: 'waiting',
      committed_steps: 3,
      started_by: null,
      start_step: null,
    },
  ]);
});

test('it refuses a route for a message the log does not hold', async () => {
  const ctx = await setupTest();

  await ctx.db.transaction().execute((tx) => taskRoutesMigration.up(tx));

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
    values (1, 1767225600000, 'task.routed', 'snapshot-a', '{}')`.execute(ctx.db);

  const settled = await Promise.allSettled([
    sql`insert into message_routes (message_sequence, task_id, routed_sequence)
    values (7, 'k3x9m2p7qa', 1)`.execute(ctx.db),
  ]);

  expect(settled).toMatchObject([{ status: 'rejected', reason: expect.any(Error) }]);
});
