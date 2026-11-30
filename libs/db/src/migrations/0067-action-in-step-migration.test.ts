import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { actionInStepMigration } from './0067-action-in-step-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: actionInStepMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it is the migration of version 67', () => {
  expect(nixieSchema.migrations.indexOf(actionInStepMigration) + 1).toBe(67);
});

test('it marks each action it upgrades as one that the action runner runs', async () => {
  const ctx = await setupTest();

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
    values (1, 1767225600000, 'task.created', 'snapshot-a', '{}'),
      (2, 1767225600000, 'action.queued', 'snapshot-a', '{}')`.execute(ctx.db);

  await sql`insert into tasks (task_id, is_conversation, state, read_cursor, last_inbox_sequence,
    committed_steps, step_errors, claimable_at, created_sequence, updated_sequence)
    values ('k3v8n2p6wd', 0, 'waiting', 1, 1, 1, 0, 0, 1, 1)`.execute(ctx.db);

  await sql`insert into actions (action_id, task_id, step_key, action_hash, tool, status,
    attempt_count, attempt_open, next_attempt_at, reason, queued_sequence, outcome_sequence,
    updated_sequence)
    values ('5e0b2c4a-81f7-4d3e-9a6c-0f2d7b1e8c35', 'k3v8n2p6wd', 'k3v8n2p6wd:1', 'hash-a', 'send',
      'pending', 0, 0, 1767225600000, null, 2, null, 2)`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => actionInStepMigration.up(tx));

  const rows = await sql`select runs_in_step from actions`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([{ runs_in_step: 0 }]);
});
