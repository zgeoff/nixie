import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { erasureTargetIndexMigration } from './0102-erasure-target-index-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: erasureTargetIndexMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    migrate: () => db.transaction().execute((tx) => erasureTargetIndexMigration.up(tx)),
  };
}

test('it registers as migration 102, which the release before cannot read', () => {
  expect(nixieSchema.migrations.indexOf(erasureTargetIndexMigration) + 1).toBe(102);
  expect(nixieSchema.oldestReader).toBeGreaterThanOrEqual(102);
});

test('it answers a lookup of the targets that an erasure names from the index', async () => {
  const ctx = await setupTest();

  await ctx.migrate();

  const plan = await sql`explain query plan
    select json_extract(payload, '$.targetID') as target_id
    from records
    where kind = 'erasure.started'
      and json_extract(payload, '$.targetID') in ('1', '2')`.execute(ctx.db);

  const details = z.array(z.object({ detail: z.string() })).parse(plan.rows);

  expect(details.map((row) => row.detail)).toContainEqual(
    expect.stringContaining('records_by_erasure_target'),
  );
});
