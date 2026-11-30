import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { memoryKindsMigration } from './0016-memory-kinds-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: memoryKindsMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 16', () => {
  expect(nixieSchema.migrations.indexOf(memoryKindsMigration) + 1).toBe(16);
});

test('it gives every existing item the fact kind, and runs again without a change', async () => {
  const ctx = await setupTest();

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
    values (1, 1767225600000, 'memory.version_added', 'snapshot-a', '{}')`.execute(ctx.db);

  await sql`insert into memory_items (item_id, version, state, is_pinned, created_sequence,
    updated_sequence, short_id) values
    ('3f6c1a52-8e0b-4d7a-9c21-5b7e4f0d9a13', 1, 'active', 0, 1, 1, 'b7kq2m9xza')`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => memoryKindsMigration.up(tx));
  await ctx.db.transaction().execute((tx) => memoryKindsMigration.up(tx));

  const rows = await sql`select item_id, kind from memory_items`.execute(ctx.db);

  expect(rows.rows).toStrictEqual([
    { item_id: '3f6c1a52-8e0b-4d7a-9c21-5b7e4f0d9a13', kind: 'fact' },
  ]);
});

test('it adds the kind to memory proposals', async () => {
  const ctx = await setupTest();

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
    values (1, 1767225600000, 'memory.version_added', 'snapshot-a', '{}')`.execute(ctx.db);

  await sql`insert into memory_items (item_id, version, state, is_pinned, created_sequence,
    updated_sequence, short_id) values
    ('3f6c1a52-8e0b-4d7a-9c21-5b7e4f0d9a13', 1, 'active', 0, 1, 1, 'b7kq2m9xza')`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => memoryKindsMigration.up(tx));

  const columns = await sql`select name, dflt_value from pragma_table_info('memory_proposals')
    where name = 'kind'`.execute(ctx.db);

  expect(columns.rows).toStrictEqual([{ name: 'kind', dflt_value: "'fact'" }]);
});
