import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { connectionsMigration } from './0083-connections-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 83', () => {
  expect(nixieSchema.migrations.indexOf(connectionsMigration) + 1).toBe(83);
});

test('it creates the table that holds each connection', async () => {
  const ctx = await setupTest();

  const columns =
    await sql`select name from pragma_table_info('connections') order by cid limit 17`.execute(
      ctx.db,
    );

  expect(columns.rows).toStrictEqual([
    { name: 'connection_id' },
    { name: 'short_id' },
    { name: 'connector_id' },
    { name: 'oauth_client_id' },
    { name: 'key_id' },
    { name: 'account_sealed' },
    { name: 'token_key_id' },
    { name: 'refresh_token_sealed' },
    { name: 'status' },
    { name: 'status_reason' },
    { name: 'status_since' },
    { name: 'last_success_at' },
    { name: 'failures' },
    { name: 'retry_at' },
    { name: 'binding' },
    { name: 'removal_counter' },
    { name: 'created_at' },
  ]);
});

test('it creates the tables that hold OAuth clients and the marks of minted keys', async () => {
  const ctx = await setupTest();

  const clients =
    await sql`select name from pragma_table_info('oauth_clients') order by cid limit 8`.execute(
      ctx.db,
    );

  const marks = await sql`select name from pragma_table_info('key_marks') order by cid`.execute(
    ctx.db,
  );

  expect([clients.rows, marks.rows]).toStrictEqual([
    [
      { name: 'oauth_client_id' },
      { name: 'connector_id' },
      { name: 'provider_client_id' },
      { name: 'key_id' },
      { name: 'secret_sealed' },
      { name: 'removal_counter' },
      { name: 'created_at' },
      { name: 'removed_at' },
    ],
    [{ name: 'key_id' }, { name: 'marked_at' }],
  ]);
});

test('it keeps each connection when it runs again', async () => {
  const ctx = await setupTest();

  await sql`pragma foreign_keys = off`.execute(ctx.db);

  await sql`insert into connections (connection_id, short_id, oauth_client_id, key_id, status, status_since, created_at)
    values ('a-connection', 'k3x9m2p7qa', 'a-client', 'a-key', 'active', 1, 1)`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => connectionsMigration.up(tx));

  const connections = await sql`select connection_id from connections`.execute(ctx.db);

  expect(connections.rows).toStrictEqual([{ connection_id: 'a-connection' }]);
});
