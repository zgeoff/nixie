import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { clientLocksMigration } from './0132-client-locks-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: clientLocksMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db, upgrade: () => db.transaction().execute((tx) => clientLocksMigration.up(tx)) };
}

test('it creates a single empty set of browser locks on upgrade and replay', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();
  await ctx.upgrade();

  const rows = await readQueryRows(
    sql`select identity_id from client_locks`,
    ctx.db,
    z.object({ identity_id: z.string() }),
  );

  expect(rows).toStrictEqual([]);
});
