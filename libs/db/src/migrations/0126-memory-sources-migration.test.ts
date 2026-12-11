import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { memorySourcesMigration } from './0126-memory-sources-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: memorySourcesMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    upgrade: () => db.transaction().execute((tx) => memorySourcesMigration.up(tx)),
    writeVersion: async (versionKey: string): Promise<void> => {
      await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
        values (1, 1000, 'memory.version_added', 'snapshot', '{}')`.execute(db);

      await sql`insert into memory_items (item_id, version, state, is_pinned, created_sequence,
        updated_sequence) values ('item-1', 1, 'active', 0, 1, 1)`.execute(db);

      await sql`insert into memory_versions (
          version_key, item_id, version, change, state, sealed, origin, source,
          sequence, snapshot_hash, recorded_at
        ) values (
          ${versionKey}, 'item-1', 1, 'created', 'active', 'sealed', 'conversation', 'untrusted',
          1, 'snapshot', 1000
        )`.execute(db);
    },
    readSources: () =>
      readQueryRows(
        sql`select version_key, sources from memory_versions order by version_key`,
        db,
        z.object({ version_key: z.string(), sources: z.string().nullable() }),
      ),
  };
}

test('it is the migration of version 126', () => {
  expect(nixieSchema.migrations.indexOf(memorySourcesMigration) + 1).toBe(126);
});

test('it adds the column and leaves a version of the release before with no sources', async () => {
  const ctx = await setupTest();

  await ctx.writeVersion('item-1/1');
  await ctx.upgrade();

  const awaited = await ctx.readSources();

  expect(awaited).toStrictEqual([{ version_key: 'item-1/1', sources: null }]);
});

test('it runs twice without failing', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();
  await ctx.upgrade();
  await ctx.writeVersion('item-1/1');

  const awaited = await ctx.readSources();

  expect(awaited).toStrictEqual([{ version_key: 'item-1/1', sources: null }]);
});
