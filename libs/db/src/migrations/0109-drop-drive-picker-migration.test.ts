import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { dropDrivePickerMigration } from './0109-drop-drive-picker-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: dropDrivePickerMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return {
    db,
    upgrade: () => db.transaction().execute((tx) => dropDrivePickerMigration.up(tx)),
    writeClient: async () => {
      await sql`insert into oauth_clients (
          oauth_client_id, provider_client_id, key_id, created_at, short_id, picker_key,
          project_number
        ) values ('a-client', 'google-id', 'a-key', 1, 'q7m2x9k4ta', 'saved-key', '123456')`.execute(
        db,
      );
    },
    readColumns: () =>
      sql`select name from pragma_table_info('oauth_clients')
        where name in ('picker_key', 'project_number', 'short_id') order by name`.execute(db),
  };
}

test('it is the migration of version 109', () => {
  expect(nixieSchema.migrations.indexOf(dropDrivePickerMigration) + 1).toBe(109);
});

test('it drops the saved picker settings and keeps the client', async () => {
  const ctx = await setupTest();

  await ctx.writeClient();
  await ctx.upgrade();

  const clients = await sql`select oauth_client_id, short_id from oauth_clients`.execute(ctx.db);
  const columns = await ctx.readColumns();

  expect([clients.rows, columns.rows]).toStrictEqual([
    [{ oauth_client_id: 'a-client', short_id: 'q7m2x9k4ta' }],
    [{ name: 'short_id' }],
  ]);
});

test('it runs twice with no change', async () => {
  const ctx = await setupTest();

  await ctx.upgrade();
  await ctx.upgrade();

  const columns = await ctx.readColumns();

  expect(columns.rows).toStrictEqual([{ name: 'short_id' }]);
});
