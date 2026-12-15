import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { projectsMigration } from './0130-projects-migration';

test('it keeps a pending project write when replaying the migration', async () => {
  const testDB = await createMigrationTestDB({ before: projectsMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const upgrade = () => testDB.db.transaction().execute((tx) => projectsMigration.up(tx));

  await upgrade();

  await sql`insert into project_pending (stage_id,key_id,blob_ids) values('edit',null,'[]')`.execute(
    testDB.db,
  );

  await upgrade();

  const pending = await sql`select stage_id from project_pending`.execute(testDB.db);

  expect(pending.rows).toStrictEqual([{ stage_id: 'edit' }]);
  expect(nixieSchema.migrations.indexOf(projectsMigration) + 1).toBe(130);
});
