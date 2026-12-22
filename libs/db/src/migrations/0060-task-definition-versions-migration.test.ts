import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { taskDefinitionVersionsMigration } from './0060-task-definition-versions-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it is the migration of version 60', () => {
  expect(nixieSchema.migrations.indexOf(taskDefinitionVersionsMigration) + 1).toBe(60);
});

test('it creates the table of task definition versions', async () => {
  const ctx = await setupTest();

  await sql`insert into task_definition_versions (definition_hash, definition_id, form, files)
    values ('hash-1', 'water-plants', '{}', '{}')`.execute(ctx.db);

  const rows =
    await sql`select definition_hash, definition_id from task_definition_versions`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([{ definition_hash: 'hash-1', definition_id: 'water-plants' }]);
});

test('it refuses a second version with the same hash', async () => {
  const ctx = await setupTest();

  await sql`insert into task_definition_versions (definition_hash, definition_id, form, files)
    values ('hash-1', 'water-plants', '{}', '{}')`.execute(ctx.db);

  const insert =
    sql`insert into task_definition_versions (definition_hash, definition_id, form, files)
    values ('hash-1', 'water-plants', '{}', '{}')`.execute(ctx.db);

  await Promise.allSettled([insert]);

  await expect(insert).rejects.toMatchObject({ code: 'SQLITE_CONSTRAINT_PRIMARYKEY' });
});
