import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { voidedReplyIndexMigration } from './0074-voided-reply-index-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 74', () => {
  expect(nixieSchema.migrations.indexOf(voidedReplyIndexMigration) + 1).toBe(74);
});

test('it answers a lookup of the records that a void names from the index', async () => {
  const ctx = await setupTest();

  const plan = await sql`explain query plan
    select json_extract(payload, '$.replySequence') as reply_sequence
    from records
    where kind = 'model.reply_voided'
      and json_extract(payload, '$.replySequence') in (1, 2)`.execute(ctx.db);

  const details = z.array(z.object({ detail: z.string() })).parse(plan.rows);

  expect(details.map((row) => row.detail)).toContainEqual(
    expect.stringContaining('records_by_voided_reply_sequence'),
  );
});
