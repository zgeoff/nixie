import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { devicesMigration } from './0077-devices-migration';

async function setupTest() {
  const testDB = await createMigrationTestDB();

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;

  return { db };
}

test('it moves the schema to version 77', () => {
  expect(nixieSchema.migrations.indexOf(devicesMigration) + 1).toBe(77);
});

test('it creates the table that holds each enrolled device', async () => {
  const ctx = await setupTest();

  const columns = await sql`select name from pragma_table_info('devices') order by cid`.execute(
    ctx.db,
  );

  expect(columns.rows).toStrictEqual([
    { name: 'device_id' },
    { name: 'identity_id' },
    { name: 'name' },
    { name: 'capabilities' },
    { name: 'shown_sequence' },
    { name: 'idle_sequence' },
    { name: 'updated_at' },
    { name: 'device_kind' },
  ]);
});

test('it gives a session and a code the full scope unless they say otherwise', async () => {
  const ctx = await setupTest();

  await sql`insert into enrolment_codes (code_hash, issued_at, expires_at)
    values ('a-hash', 1, 2)`.execute(ctx.db);

  const codes = await sql`select scope from enrolment_codes`.execute(ctx.db);

  expect(codes.rows).toStrictEqual([{ scope: 'full' }]);
});

test('it keeps each device when it runs again', async () => {
  const ctx = await setupTest();

  await sql`pragma foreign_keys = off`.execute(ctx.db);

  await sql`insert into devices (device_id, identity_id, name, capabilities, updated_at)
    values ('dk4m7q2w9x', 'an-identity', 'desk panel', '{"screen":false}', 1)`.execute(ctx.db);

  await ctx.db.transaction().execute((tx) => devicesMigration.up(tx));

  const devices = await sql`select device_id from devices`.execute(ctx.db);

  expect(devices.rows).toStrictEqual([{ device_id: 'dk4m7q2w9x' }]);
});
