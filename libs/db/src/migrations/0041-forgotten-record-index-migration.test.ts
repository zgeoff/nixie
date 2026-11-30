import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { forgottenRecordIndexMigration } from './0041-forgotten-record-index-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 41', () => {
  expect(nixieSchema.migrations.indexOf(forgottenRecordIndexMigration) + 1).toBe(41);
});

test('it answers a lookup of the records that a forget names from the index', async () => {
  const ctx = await setupTest();

  const plan = await sql`explain query plan
    select json_extract(payload, '$.recordSequence') as record_sequence
    from records
    where kind = 'record.forget_started'
      and json_extract(payload, '$.recordSequence') in (1, 2)`.execute(ctx.db);

  const details = z.array(z.object({ detail: z.string() })).parse(plan.rows);

  expect(details.map((row) => row.detail)).toContainEqual(
    expect.stringContaining('records_by_forgotten_sequence'),
  );
});
