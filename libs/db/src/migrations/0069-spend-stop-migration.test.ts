import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { spendMigrationVersion } from '../migration/spend-migration-version';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { spendStopMigration } from './0069-spend-stop-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: spendStopMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  await testDB.db.transaction().execute((tx) => spendStopMigration.up(tx));

  return { db: testDB.db };
}

test('it is the migration of version 69, which spendMigrationVersion names', () => {
  expect(nixieSchema.migrations.indexOf(spendStopMigration) + 1).toBe(69);
  expect(spendMigrationVersion).toBe(69);
});

test('it creates the 4 spend tables', async () => {
  const ctx = await setupTest();

  const tables = await sql`select name from sqlite_master
    where type = 'table' and name like 'spend_%' order by name`.execute(ctx.db);

  expect(tables.rows).toStrictEqual([
    { name: 'spend_raises' },
    { name: 'spend_stop' },
    { name: 'spend_turns' },
    { name: 'spend_turns_folded' },
  ]);
});

test('it refuses a spend stop row with an id other than 1', async () => {
  const ctx = await setupTest();

  const insert = sql`insert into spend_stop (id, reason, at, updated_sequence)
    values (2, 'lost', 1, 1)`.execute(ctx.db);

  await Promise.allSettled([insert]);

  await expect(insert).rejects.toThrowWithMessage(Error, /CHECK constraint failed/u);
});
