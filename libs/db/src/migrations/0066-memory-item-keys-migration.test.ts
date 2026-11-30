import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { memoryItemKeysMigration } from './0066-memory-item-keys-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it is the migration of version 66', () => {
  expect(nixieSchema.migrations.indexOf(memoryItemKeysMigration) + 1).toBe(66);
});

test('it creates the 2 tables and their item indexes empty', async () => {
  const ctx = await setupTest();

  const names = await sql`select name from sqlite_master
    where name in ('memory_item_keys', 'memory_evidence_purges')
      or name in ('memory_item_keys_by_item', 'memory_evidence_purges_by_item')
    order by name`.execute(ctx.db);

  expect(names.rows).toStrictEqual([
    { name: 'memory_evidence_purges' },
    { name: 'memory_evidence_purges_by_item' },
    { name: 'memory_item_keys' },
    { name: 'memory_item_keys_by_item' },
  ]);
});

test('it keeps the rows when it runs again', async () => {
  const ctx = await setupTest();

  await sql`insert into memory_item_keys (key_id, item_id, kind, from_sequence)
    values ('a/b', 'a', 'generation', 4)`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => memoryItemKeysMigration.up(tx));

  const rows = await sql`select key_id from memory_item_keys`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([{ key_id: 'a/b' }]);
});
