import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { wakeMailboxIndexMigration } from './0094-wake-mailbox-index-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 91', () => {
  expect(nixieSchema.migrations.indexOf(wakeMailboxIndexMigration) + 1).toBe(94);
});

test('it answers a lookup of the wakes of one mailbox from the index', async () => {
  const ctx = await setupTest();

  const plan = await sql`explain query plan
    select key_id
    from records
    where kind = 'trigger.mail_woke'
      and json_extract(payload, '$.mailbox') = 'gmail:c1'`.execute(ctx.db);

  const details = z.array(z.object({ detail: z.string() })).parse(plan.rows);

  expect(details.map((row) => row.detail)).toContainEqual(
    expect.stringContaining('records_by_mail_woke_mailbox'),
  );
});
