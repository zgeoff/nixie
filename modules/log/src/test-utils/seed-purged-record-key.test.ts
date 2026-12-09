import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { readTestRecordKeyRows } from './read-test-record-key-rows';
import { seedPurgedRecordKey } from './seed-purged-record-key';
import { startTestLog } from './start-test-log';

function setupTest() {
  return startTestLog();
}

test('it keeps the key in the key store and lists it for removal', async () => {
  const ctx = await setupTest();

  await seedPurgedRecordKey(ctx.writer, 'key-of-a-removed-record');

  const keys = await readTestRecordKeyRows(ctx.writer);
  const listed = await sql`select key_id from purged_record_keys`.execute(ctx.writer.db);

  expect({ keys, listed: listed.rows }).toStrictEqual({
    keys: [{ key_id: 'key-of-a-removed-record', wrapped: expect.any(Uint8Array) }],
    listed: [{ key_id: 'key-of-a-removed-record' }],
  });
});
