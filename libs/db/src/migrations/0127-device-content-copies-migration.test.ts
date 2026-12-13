import { expect, onTestFinished, test } from 'bun:test';
import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import { nixieSchema } from '../schema/nixie-schema';
import { createMigrationTestDB } from '../test-utils/create-migration-test-db';
import { deviceContentCopiesMigration } from './0127-device-content-copies-migration';

test('it is the migration of version 127', () => {
  expect(nixieSchema.migrations.indexOf(deviceContentCopiesMigration) + 1).toBe(127);
});

test('it keeps both sources on a second upgrade', async () => {
  const testDB = await createMigrationTestDB({ before: deviceContentCopiesMigration });

  onTestFinished(() => testDB[Symbol.asyncDispose]());

  const db = testDB.db;
  const upgrade = () => db.transaction().execute((tx) => deviceContentCopiesMigration.up(tx));

  const readSources = () =>
    readQueryRows(
      sql`select source_sequence from device_content_copies order by source_sequence`,
      db,
      z.object({ source_sequence: z.number() }),
    );

  await sql`insert into records (sequence, recorded_at, kind, snapshot_hash, payload) values
    (1, 1000, 'device.region_shown', 'snapshot', '{}'),
    (2, 1001, 'device.region_shown', 'snapshot', '{}'),
    (3, 1002, 'tool_result', 'snapshot', '{}')`.execute(db);

  await upgrade();

  await sql`insert into device_content_copies values (1,3), (2,3)`.execute(db);

  await upgrade();

  const after = await readSources();

  expect(after).toStrictEqual([{ source_sequence: 1 }, { source_sequence: 2 }]);
});
