import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { actionReconciliationMigration } from './0058-action-reconciliation-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: actionReconciliationMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 58', () => {
  expect(nixieSchema.migrations.indexOf(actionReconciliationMigration) + 1).toBe(58);
});

test('it gives an action it upgrades the routine class, no hold and no unknowns', async () => {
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

  await ctx.db.transaction().execute((tx) => actionReconciliationMigration.up(tx));

  const rows =
    await sql`select call_sequence, deadline_at, risk_class, is_approved, held_by_proposal_id,
    unknown_streak, first_attempt_at, last_attempt_at, reconcile_at from actions`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([
    {
      call_sequence: null,
      deadline_at: null,
      risk_class: 'routine',
      is_approved: 0,
      held_by_proposal_id: null,
      unknown_streak: 0,
      first_attempt_at: null,
      last_attempt_at: null,
      reconcile_at: null,
    },
  ]);
});
