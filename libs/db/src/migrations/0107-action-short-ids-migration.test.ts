import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { actionShortIDsMigration } from './0107-action-short-ids-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: actionShortIDsMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    upgrade: () => db.transaction().execute((tx) => actionShortIDsMigration.up(tx)),
  };
}

test('it is the migration of version 107', () => {
  expect(nixieSchema.migrations.indexOf(actionShortIDsMigration) + 1).toBe(107);
});

test('it leaves the short ID of an action of the release before empty', async () => {
  const ctx = await setupTest();

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
    values (1, 1767225600000, 'task.created', 'snapshot-a', '{}')`.execute(ctx.db);

  await sql`insert into tasks (task_id, is_conversation, state, read_cursor, last_inbox_sequence,
    committed_steps, step_errors, claimable_at, created_sequence, updated_sequence)
    values ('t1', 0, 'waiting', 1, 1, 1, 0, 0, 1, 1)`.execute(ctx.db);

  await sql`insert into actions (action_id, task_id, step_key, action_hash, tool, status,
      attempt_count, attempt_open, next_attempt_at, queued_sequence, updated_sequence, risk_class,
      is_approved, unknown_streak, runs_in_step, refused_count, is_runner)
    values ('a1', 't1', 's1', 'h1', 'mail.send', 'done', 0, 0, 0, 1, 1, 'routine', 0, 0, 0, 0, 0)`.execute(
    ctx.db,
  );

  await ctx.upgrade();

  const rows = await sql`select action_id, short_id from actions`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([{ action_id: 'a1', short_id: null }]);
});
