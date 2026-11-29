import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Kysely, sql } from 'kysely';
import { runMigrations } from '../migration/run-migrations';
import { nixieSchema } from '../schema/nixie-schema';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect';
import { readRunPrefix } from '../test-utils/read-run-prefix';
import { taskWaitsMigration } from './0105-task-waits-migration';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const prefix = await readRunPrefix();
  const directory = await mkdtemp(join(tmpdir(), `${prefix}nixie-task-waits-migration-`));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const db = new Kysely<unknown>({
    dialect: buildSqliteWorkerDialect(join(directory, 'nixie.db')),
  });

  stack.defer(() => db.destroy());

  return {
    db,
    startPreviousRelease: () =>
      runMigrations(db, {
        schema: { migrations: nixieSchema.migrations.slice(0, 104), oldestReader: 0 },
        copyDir: directory,
      }),
    upgrade: () => runMigrations(db, { schema: nixieSchema, copyDir: directory }),
  };
}

test('it is the migration of version 105', () => {
  expect(nixieSchema.migrations.indexOf(taskWaitsMigration) + 1).toBe(105);
});

test('it adds the waits table to a database of the release before, empty', async () => {
  const ctx = await setupTest();

  await ctx.startPreviousRelease();
  await ctx.upgrade();

  const rows = await sql`select count(*) as total from task_waits`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([{ total: 0 }]);
});
