import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { gapTablesMigration } from './0057-gap-tables-migration';
import { proposalsPromptFamilyMigration } from './0097-proposals-prompt-family-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: proposalsPromptFamilyMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it is the migration of version 57', () => {
  expect(nixieSchema.migrations.indexOf(gapTablesMigration) + 1).toBe(57);
});

test('it creates the gap tables', async () => {
  const ctx = await setupTest();

  await sql`insert into gap_groups (group_hash) values ('group-1')`.execute(ctx.db);

  await sql`insert into gap_answers (proposal_id, group_hash, answer, answered_at, answered_sequence)
    values ('p-1', 'group-1', 'approved', 1000, 5)`.execute(ctx.db);

  const rows = await sql`select group_hash, answer from gap_answers`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([{ group_hash: 'group-1', answer: 'approved' }]);
});

test('it refuses an answer that is neither approved nor declined', async () => {
  const ctx = await setupTest();

  const insert =
    sql`insert into gap_answers (proposal_id, group_hash, answer, answered_at, answered_sequence)
    values ('p-1', 'group-1', 'lapsed', 1000, 5)`.execute(ctx.db);

  await Promise.allSettled([insert]);

  await expect(insert).rejects.toMatchObject({ code: 'SQLITE_CONSTRAINT_CHECK' });
});
