import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { captureRewrittenMigration } from './0047-capture-rewritten-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 47', () => {
  expect(nixieSchema.migrations.indexOf(captureRewrittenMigration) + 1).toBe(47);
});

test('it marks a capture written without the column as not rewritten', async () => {
  const ctx = await setupTest();

  await sql`insert into turn_input_captures
    (capture_id, task_id, step_run_id, role, profile, model, harness, source, state, opened_at)
    values ('c', 't', 's', 'task', 'p', 'm', 'agent-sdk', 'gateway', 'open', 1)`.execute(ctx.db);

  const stored = await sql`select is_rewritten from turn_input_captures`.execute(ctx.db);

  expect(stored.rows).toStrictEqual([{ is_rewritten: 0 }]);
});
