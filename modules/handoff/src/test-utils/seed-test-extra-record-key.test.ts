import { expect, test } from 'bun:test';
import { readTestTriggerRows } from './read-test-trigger-rows';
import { seedTestExtraRecordKey } from './seed-test-extra-record-key';
import { startTestSource } from './start-test-source';

async function setupTest() {
  return { source: await startTestSource() };
}

test('it adds one row to the key store', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  await seedTestExtraRecordKey(ctx.source.sourceDir);

  const rows = await readTestTriggerRows(ctx.source.sourceDir);

  expect(rows.keyCount).toBe(2);
});
