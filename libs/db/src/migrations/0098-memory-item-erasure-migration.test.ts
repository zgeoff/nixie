import { expect, onTestFinished, test } from 'bun:test';
import { runMigrations } from '../migration/run-migrations';
import { nixieSchema } from '../schema/nixie-schema';
import { SchemaTooNewError } from '../schema/schema-too-new-error';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { memoryItemErasureMigration } from './0098-memory-item-erasure-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: memoryItemErasureMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    upgrade: () => runMigrations(db, { schema: nixieSchema, copyDir: testDB.directory }),
    startPreviousRelease: () =>
      runMigrations(db, {
        schema: { migrations: nixieSchema.migrations.slice(0, 97), oldestReader: 0 },
        copyDir: testDB.directory,
      }),
  };
}

test('it registers as migration 98, which the release before cannot read', () => {
  expect(nixieSchema.migrations.indexOf(memoryItemErasureMigration) + 1).toBe(98);
  expect(nixieSchema.oldestReader).toBeGreaterThanOrEqual(98);
});

test('it refuses to open the upgraded database to the release before it', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const run = ctx.startPreviousRelease();

  await Promise.allSettled([run]);

  expect(run).rejects.toBeInstanceOf(SchemaTooNewError);
});
