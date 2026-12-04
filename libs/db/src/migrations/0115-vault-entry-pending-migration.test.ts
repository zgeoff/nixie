import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { vaultEntryPendingMigration } from './0115-vault-entry-pending-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: vaultEntryPendingMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    upgrade: () => db.transaction().execute((tx) => vaultEntryPendingMigration.up(tx)),
    readColumns: async () => {
      const columns = await sql`select name from pragma_table_info('vault_entries')`.execute(db);

      const rows: unknown = columns.rows;

      return z
        .array(z.object({ name: z.string() }))
        .parse(rows)
        .map((column) => column.name);
    },
  };
}

test('it is the migration of version 115', () => {
  expect(nixieSchema.migrations.indexOf(vaultEntryPendingMigration) + 1).toBe(115);
});

test('it adds the added time and the notice flag to the entries', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();

  const columns = await ctx.readColumns();

  expect(columns).toIncludeAllMembers(['created_at', 'is_noticed']);
});
