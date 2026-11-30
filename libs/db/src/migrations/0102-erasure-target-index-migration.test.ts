import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { runMigrations } from '../migration/run-migrations';
import { nixieSchema } from '../schema/nixie-schema';
import { SchemaTooNewError } from '../schema/schema-too-new-error';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { erasureTargetIndexMigration } from './0102-erasure-target-index-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: erasureTargetIndexMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    migrate: () => db.transaction().execute((tx) => erasureTargetIndexMigration.up(tx)),
    upgrade: () => runMigrations(db, { schema: nixieSchema, copyDir: testDB.directory }),
    startPreviousRelease: () =>
      runMigrations(db, {
        schema: { migrations: nixieSchema.migrations.slice(0, 101), oldestReader: 0 },
        copyDir: testDB.directory,
      }),
  };
}

test('it registers as migration 102, which the release before cannot read', () => {
  expect(nixieSchema.migrations.indexOf(erasureTargetIndexMigration) + 1).toBe(102);
  expect(nixieSchema.oldestReader).toBeGreaterThanOrEqual(102);
});

test('it refuses to open the upgraded database to the release before it', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const run = ctx.startPreviousRelease();

  await Promise.allSettled([run]);

  expect(run).rejects.toBeInstanceOf(SchemaTooNewError);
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
