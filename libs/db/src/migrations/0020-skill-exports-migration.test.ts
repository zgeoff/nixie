import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { skillExportsMigration } from './0020-skill-exports-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 20', () => {
  expect(nixieSchema.migrations.indexOf(skillExportsMigration) + 1).toBe(20);
});

test('it keeps each export row when it runs again', async () => {
  const ctx = await setupTest();

  await sql`insert into skill_versions (skill_hash, name, frontmatter, files)
    values ('skill-a', 'tide-tables', '{}', '{"SKILL.md":"# Tides"}')`.execute(ctx.db);

  await sql`insert into written_skills (approval_id, proposal_id, name, skill_hash, state,
    approved_at, updated_at)
    values ('approval-a', 'k3vq8m2xpa', 'tide-tables', 'skill-a', 'in_force', 1, 1)`.execute(
    ctx.db,
  );

  await sql`insert into skill_exports (approval_id, state, base_hash, pull_request_number,
    pull_request_url, updated_at)
    values ('approval-a', 'opened', null, 7, 'https://github.test/pull/7', 2)`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => skillExportsMigration.up(tx));

  const rows = await sql`select approval_id, state from skill_exports`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([{ approval_id: 'approval-a', state: 'opened' }]);
});

test('it refuses an export of no skill that nixie wrote', async () => {
  const ctx = await setupTest();

  const settled = await Promise.allSettled([
    sql`insert into skill_exports (approval_id, state, base_hash,
    pull_request_number, pull_request_url, updated_at)
    values ('approval-a', 'opened', null, 7, 'https://github.test/pull/7', 2)`.execute(ctx.db),
  ]);

  expect(settled).toMatchObject([{ status: 'rejected', reason: expect.any(Error) }]);
});
