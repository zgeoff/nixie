import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { startDatabase } from '@heynixie/db/database';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { writeRecords } from '../record/write-records';
import { readTestRecordKeyRows } from '../test-utils/read-test-record-key-rows';
import { startTestLog } from '../test-utils/start-test-log';
import type { LogTables } from '../types';
import { removePurgedRecordKeys } from './remove-purged-record-keys';

async function setupTest() {
  const testLog = await startTestLog({ keyStoreBusyTimeoutMs: 50 });

  return {
    ...testLog,
    removePurgedRecordKeys: () => removePurgedRecordKeys(testLog.log),
    writeKeyedRecord: async (text: string): Promise<string> => {
      const [record] = await writeRecords(testLog.log, [
        {
          kind: 'owner_message',
          definitions: { snapshotHash: 'sha256:aa11' },
          erasable: { text },
        },
      ]);

      invariant(record, 'the log wrote the record');

      const row = await testLog.writer.db
        .$extendTables<LogTables>()
        .selectFrom('records')
        .select('key_id')
        .where('sequence', '=', record.sequence)
        .executeTakeFirstOrThrow();

      invariant(row.key_id !== null, 'the record has a key');

      return row.key_id;
    },
    writePurgedKey: async (keyID: string): Promise<void> => {
      await sql`insert into purged_record_keys (key_id) values (${keyID})`.execute(
        testLog.writer.db,
      );
    },
    readPurgedKeys: async (): Promise<string[]> => {
      const rows = await testLog.writer.db
        .$extendTables<LogTables>()
        .selectFrom('purged_record_keys')
        .select('key_id')
        .execute();

      return rows.map((row) => row.key_id);
    },
    readKeyIDs: async (): Promise<string[]> => {
      const rows = await readTestRecordKeyRows(testLog.writer);

      return rows.map((row) => row.key_id);
    },
    holdKeyStoreRead: async (): Promise<() => Promise<void>> => {
      const reader = startDatabase(join(testLog.dataDir, 'keys.db'));

      onTestFinished(() => reader.destroy());

      await sql`begin`.execute(reader);
      await sql`select count(*) from record_keys`.execute(reader);

      return async () => {
        await sql`rollback`.execute(reader);
      };
    },
  };
}

test('it deletes each listed key from the key store and empties the list', async () => {
  const ctx = await setupTest();
  const purged = await ctx.writeKeyedRecord('The gate code is 4417.');
  const kept = await ctx.writeKeyedRecord('The bins go out on Tuesday.');

  await ctx.writePurgedKey(purged);

  const removed = await ctx.removePurgedRecordKeys();

  expect(removed).toBe(1);

  expect({ keys: await ctx.readKeyIDs(), listed: await ctx.readPurgedKeys() }).toStrictEqual({
    keys: [kept],
    listed: [],
  });
});

test('it deletes nothing and leaves the key store as it was when the list is empty', async () => {
  const ctx = await setupTest();
  const kept = await ctx.writeKeyedRecord('The bins go out on Tuesday.');

  await ctx.removePurgedRecordKeys();

  const removed = await ctx.removePurgedRecordKeys();

  expect(removed).toBe(0);

  const keys = await ctx.readKeyIDs();

  expect(keys).toStrictEqual([kept]);
});

test('it keeps the list when the checkpoint fails, and the next call empties it', async () => {
  const ctx = await setupTest();
  const purged = await ctx.writeKeyedRecord('The gate code is 4417.');

  await ctx.writePurgedKey(purged);

  const release = await ctx.holdKeyStoreRead();

  await Promise.allSettled([ctx.removePurgedRecordKeys()]);

  await release();

  const finished = await ctx.removePurgedRecordKeys();

  expect(finished).toBe(0);

  expect({ keys: await ctx.readKeyIDs(), listed: await ctx.readPurgedKeys() }).toStrictEqual({
    keys: [],
    listed: [],
  });
});

test('it refuses with the key store busy and leaves the listed key in the list', async () => {
  const ctx = await setupTest();
  const purged = await ctx.writeKeyedRecord('The gate code is 4417.');

  await ctx.writePurgedKey(purged);
  await ctx.holdKeyStoreRead();

  const [removed] = await Promise.allSettled([ctx.removePurgedRecordKeys()]);

  expect(removed).toMatchObject({ status: 'rejected', reason: { name: 'KeyStoreBusyError' } });

  const listed = await ctx.readPurgedKeys();

  expect(listed).toStrictEqual([purged]);
});
