import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { taskMessagesMigration } from './0027-task-messages-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: taskMessagesMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 27', () => {
  expect(nixieSchema.migrations.indexOf(taskMessagesMigration) + 1).toBe(27);
});

test('it keeps each task of a database it upgrades, with a step hop of 0', async () => {
  const ctx = await setupTest();

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
    values (1, 1767225600000, 'task.created', 'snapshot-a', '{}')`.execute(ctx.db);

  await sql`insert into tasks (task_id, is_conversation, state, read_cursor, last_inbox_sequence,
    committed_steps, step_errors, claimable_at, created_sequence, updated_sequence)
    values ('notes-indexer', 0, 'waiting', 1, 1, 4, 0, 0, 1, 1)`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => taskMessagesMigration.up(tx));

  const rows = await sql`select task_id, is_conversation, state, read_cursor, last_inbox_sequence,
    committed_steps, step_errors, claimable_at, created_sequence, updated_sequence, step_hop
    from tasks`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([
    {
      task_id: 'notes-indexer',
      is_conversation: 0,
      state: 'waiting',
      read_cursor: 1,
      last_inbox_sequence: 1,
      committed_steps: 4,
      step_errors: 0,
      claimable_at: 0,
      created_sequence: 1,
      updated_sequence: 1,
      step_hop: 0,
    },
  ]);
});

test('it refuses a task message of a kind the tool does not send', async () => {
  const ctx = await setupTest();

  await ctx.db.transaction().execute((tx) => taskMessagesMigration.up(tx));

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
    values (1, 1767225600000, 'task_message', 'snapshot-a', '{}')`.execute(ctx.db);

  const settled = await Promise.allSettled([
    sql`insert into task_messages (message_id, from_task, to_task, kind,
    reply_to, wait_state, sent_sequence)
    values ('k3vq8m2xpa', 'notes-indexer', 'conversation', 'shout', null, 'none', 1)`.execute(
      ctx.db,
    ),
  ]);

  expect(settled).toMatchObject([{ status: 'rejected', reason: expect.any(Error) }]);
});
