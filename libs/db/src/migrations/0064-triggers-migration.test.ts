import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { triggersMigration } from './0064-triggers-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    writeKey: (sourceKey: string) =>
      sql`insert into trigger_keys (source_key, sequence) values (${sourceKey}, 1)`.execute(db),
  };
}

test('it is the migration of version 64', () => {
  expect(nixieSchema.migrations.indexOf(triggersMigration) + 1).toBe(64);
});

test('it creates the 3 tables empty', async () => {
  const ctx = await setupTest();

  const names = await sql`select name from sqlite_master
    where type = 'table' and name like 'trigger_%' order by name`.execute(ctx.db);

  expect(names.rows).toStrictEqual([
    { name: 'trigger_definitions' },
    { name: 'trigger_keys' },
    { name: 'trigger_sources' },
  ]);
});

test('it refuses a second write of one trigger key', async () => {
  const ctx = await setupTest();

  await ctx.writeKey('schedule\nwater-the-tomatoes|2027-03-12T08:00');

  const second = ctx.writeKey('schedule\nwater-the-tomatoes|2027-03-12T08:00');

  await Promise.allSettled([second]);

  await expect(second).rejects.toMatchObject({ code: 'SQLITE_CONSTRAINT_PRIMARYKEY' });
});

test('it keeps the rows when it runs again', async () => {
  const ctx = await setupTest();

  await ctx.writeKey('schedule\nwater-the-tomatoes|2027-03-12T08:00');
  await ctx.db.transaction().execute((tx) => triggersMigration.up(tx));

  const rows = await sql`select source_key from trigger_keys`.execute(ctx.db);

  expect(rows.rows).toHaveLength(1);
});
