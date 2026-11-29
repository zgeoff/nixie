import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Kysely, sql } from 'kysely';
import { runMigrations } from '../migration/run-migrations';
import { nixieSchema } from '../schema/nixie-schema';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect';
import { backupRestoreChecksMigration } from './0105-backup-restore-checks-migration';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-restore-checks-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const db = new Kysely<unknown>({
    dialect: buildSqliteWorkerDialect(join(directory, 'nixie.db')),
  });

  stack.defer(() => db.destroy());

  await runMigrations(db, { schema: nixieSchema, copyDir: directory });

  return { db };
}

test('it moves the schema to version 105', () => {
  expect(nixieSchema.migrations.indexOf(backupRestoreChecksMigration) + 1).toBe(105);
});

test('it keeps a requested check with no finish time', async () => {
  const ctx = await setupTest();

  await sql`insert into backup_restore_checks (requested_at, state)
    values (1798761600000, 'requested')`.execute(ctx.db);

  const rows = await sql`select * from backup_restore_checks`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([
    { requested_at: 1_798_761_600_000, state: 'requested', finished_at: null, detail: null },
  ]);
});

test('it refuses a check whose state is none of the three', async () => {
  const ctx = await setupTest();

  const settled = await Promise.allSettled([
    sql`insert into backup_restore_checks (requested_at, state)
      values (1798761600000, 'late')`.execute(ctx.db),
  ]);

  expect(settled).toMatchObject([
    { status: 'rejected', reason: { message: expect.stringContaining('constraint failed') } },
  ]);
});
