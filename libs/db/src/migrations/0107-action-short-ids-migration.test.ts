import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Kysely, sql } from 'kysely';
import { runMigrations } from '../migration/run-migrations';
import { nixieSchema } from '../schema/nixie-schema';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect';
import { readRunPrefix } from '../test-utils/read-run-prefix';
import { actionShortIDsMigration } from './0107-action-short-ids-migration';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const prefix = await readRunPrefix();
  const directory = await mkdtemp(join(tmpdir(), `${prefix}nixie-action-short-ids-migration-`));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const db = new Kysely<unknown>({
    dialect: buildSqliteWorkerDialect(join(directory, 'nixie.db')),
  });

  stack.defer(() => db.destroy());

  return {
    db,
    startPreviousRelease: () =>
      runMigrations(db, {
        schema: { migrations: nixieSchema.migrations.slice(0, 106), oldestReader: 0 },
        copyDir: directory,
      }),
    upgrade: () => runMigrations(db, { schema: nixieSchema, copyDir: directory }),
  };
}

test('it is the migration of version 107', () => {
  expect(nixieSchema.migrations.indexOf(actionShortIDsMigration) + 1).toBe(107);
});

test('it leaves the short ID of an action of the release before empty', async () => {
  const ctx = await setupTest();

  await ctx.startPreviousRelease();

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
