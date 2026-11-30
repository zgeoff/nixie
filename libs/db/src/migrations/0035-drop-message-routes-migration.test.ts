import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { dropMessageRoutesMigration } from './0035-drop-message-routes-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB({ before: dropMessageRoutesMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 35, which the release before cannot read', () => {
  expect(nixieSchema.migrations.indexOf(dropMessageRoutesMigration) + 1).toBe(35);
  expect(nixieSchema.oldestReader).toBeGreaterThanOrEqual(35);
});

test('it drops the message routes of a database it upgrades, rows and all', async () => {
  const ctx = await setupTest();

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
    values (1, 1767225600000, 'owner_message', 'snapshot-a', '{}')`.execute(ctx.db);

  await sql`insert into message_routes (message_sequence, task_id, routed_sequence)
    values (1, 'k3x9m2p7qa', 1)`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => dropMessageRoutesMigration.up(tx));

  const tables =
    await sql`select name from sqlite_master where type = 'table' and name = 'message_routes'`.execute(
      ctx.db,
    );

  expect(tables.rows).toStrictEqual([]);
});

test('it keeps the records the message routes pointed at', async () => {
  const ctx = await setupTest();

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload)
    values (1, 1767225600000, 'owner_message', 'snapshot-a', '{}')`.execute(ctx.db);

  await sql`insert into message_routes (message_sequence, task_id, routed_sequence)
    values (1, 'k3x9m2p7qa', 1)`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => dropMessageRoutesMigration.up(tx));

  const records = await sql`select sequence, kind from records`.execute(ctx.db);

  expect(records.rows).toStrictEqual([{ sequence: 1, kind: 'owner_message' }]);
});
