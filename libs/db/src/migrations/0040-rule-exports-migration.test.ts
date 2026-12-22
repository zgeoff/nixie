import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { ruleExportsMigration } from './0040-rule-exports-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 40', () => {
  expect(nixieSchema.migrations.indexOf(ruleExportsMigration) + 1).toBe(40);
});

test('it refuses a rule export state outside opened and closed', async () => {
  const ctx = await setupTest();

  const insert = sql`insert into rule_exports (export_id, state, updated_at)
    values ('export-a', 'merged', 1)`.execute(ctx.db);

  await Promise.allSettled([insert]);

  await expect(insert).rejects.toMatchObject({ code: 'SQLITE_CONSTRAINT_CHECK' });
});
