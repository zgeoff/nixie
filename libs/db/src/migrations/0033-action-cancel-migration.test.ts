import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { actionCancelMigration } from './0033-action-cancel-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: actionCancelMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 33', () => {
  expect(nixieSchema.migrations.indexOf(actionCancelMigration) + 1).toBe(33);
});

test('it records the stop that cancelled an action', async () => {
  const ctx = await setupTest();

  await ctx.db.transaction().execute((tx) => actionCancelMigration.up(tx));

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
    values (1, 1767225600000, 'task.created', 'snapshot-a', '{}'),
      (2, 1767225600000, 'action.queued', 'snapshot-a', '{}'),
      (3, 1767225600000, 'task.stopped', 'snapshot-a', '{}')`.execute(ctx.db);

  await sql`insert into tasks (task_id, is_conversation, state, read_cursor, last_inbox_sequence,
    committed_steps, step_errors, claimable_at, created_sequence, updated_sequence)
    values ('k3v8n2p6wd', 0, 'stopped', 1, 1, 1, 0, 0, 1, 1)`.execute(ctx.db);

  await sql`insert into actions (action_id, task_id, step_key, action_hash, tool, status,
    attempt_count, attempt_open, next_attempt_at, reason, queued_sequence, outcome_sequence,
    updated_sequence, cancelled_sequence)
    values ('f6a2c8e4-0b5d-4f39-a7e1-3d9b5c1f7a28', 'k3v8n2p6wd', 'k3v8n2p6wd:1', 'hash-e', 'send',
      'pending', 0, 0, 1767225600000, null, 2, null, 3, 3)`.execute(ctx.db);

  const cancelled = await sql`select status, cancelled_sequence from actions`.execute(ctx.db);

  expect(cancelled.rows).toStrictEqual([{ status: 'pending', cancelled_sequence: 3 }]);
});
