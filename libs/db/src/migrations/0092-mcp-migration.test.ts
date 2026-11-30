import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { mcpMigration } from './0092-mcp-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 92', () => {
  expect(nixieSchema.migrations.indexOf(mcpMigration) + 1).toBe(92);
});

test('it creates the tables of the servers, their tools and the tool forms', async () => {
  const ctx = await setupTest();

  const servers = await sql`select name from pragma_table_info('mcp_servers') order by cid`.execute(
    ctx.db,
  );

  const tools = await sql`select name from pragma_table_info('mcp_tools') order by cid`.execute(
    ctx.db,
  );

  const forms =
    await sql`select name from pragma_table_info('mcp_tool_forms') order by cid`.execute(ctx.db);

  expect([servers.rows, tools.rows, forms.rows]).toStrictEqual([
    [
      { name: 'server_id' },
      { name: 'state' },
      { name: 'url' },
      { name: 'client_id' },
      { name: 'scope' },
      { name: 'trusted' },
      { name: 'private_range' },
      { name: 'requested' },
      { name: 'proposal_id' },
      { name: 'client_credential_id' },
      { name: 'grant_credential_id' },
      { name: 'grant_binding' },
      { name: 'updated_sequence' },
    ],
    [
      { name: 'tool' },
      { name: 'server_id' },
      { name: 'pinned_hash' },
      { name: 'latest_hash' },
      { name: 'state' },
      { name: 'hidden_reason' },
      { name: 'proposal_id' },
      { name: 'updated_sequence' },
    ],
    [{ name: 'hash' }, { name: 'listed_seq' }],
  ]);
});

test('it keeps each server when it runs again', async () => {
  const ctx = await setupTest();

  await sql`insert into mcp_servers (server_id, state, updated_sequence)
    values ('tracker', 'held', 1)`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => mcpMigration.up(tx));

  const servers = await sql`select server_id from mcp_servers`.execute(ctx.db);

  expect(servers.rows).toStrictEqual([{ server_id: 'tracker' }]);
});
