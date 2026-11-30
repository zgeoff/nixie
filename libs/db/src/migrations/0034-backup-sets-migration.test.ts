import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { backupSetsMigration } from './0034-backup-sets-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 34', () => {
  expect(nixieSchema.migrations.indexOf(backupSetsMigration) + 1).toBe(34);
});

test('it keeps a staged set with no receipt yet', async () => {
  const ctx = await setupTest();

  await sql`insert into backup_sets (sequence, kind, state, log_head, staged_at)
    values (1, 'scheduled', 'staged', 12, 1798761600000)`.execute(ctx.db);

  const rows = await sql`select * from backup_sets`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([
    {
      sequence: 1,
      kind: 'scheduled',
      state: 'staged',
      log_head: 12,
      staged_at: 1_798_761_600_000,
      received_at: null,
      data_snapshot_id: null,
      key_snapshot_id: null,
      receipt: null,
    },
  ]);
});

test.each([
  ['state', 'scheduled', 'uploading'],
  ['kind', 'manual', 'staged'],
])('it refuses a set whose %s the stager never writes', async (column, kind, state) => {
  const ctx = await setupTest();

  const settled = await Promise.allSettled([
    sql`insert into backup_sets (sequence, kind, state, log_head, staged_at)
    values (1, ${kind}, ${state}, 12, 1798761600000)`.execute(ctx.db),
  ]);

  expect(settled).toMatchObject([
    {
      status: 'rejected',
      reason: {
        message: expect.stringContaining(`CHECK constraint failed: ${column} in`),
      },
    },
  ]);
});
