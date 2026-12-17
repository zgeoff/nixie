import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { withDataFiles } from '../check/with-data-files';
import { seedTestSwappedRecordKey } from './seed-test-swapped-record-key';
import { startTestSource } from './start-test-source';

async function setupTest() {
  const source = await startTestSource();

  return {
    source,
    readStatus: (sequence: number) =>
      withDataFiles(source.sourceDir, async (reader) => {
        const [entry] = await readRecords(
          { writer: reader, deploymentKey: source.log.deploymentKey },
          { afterSequence: sequence - 1, limit: 1 },
        );

        return entry?.record.erasable.status;
      }),
  };
}

test('it leaves a record whose text does not decrypt with the key that opens', async () => {
  const ctx = await setupTest();
  const sequence = await ctx.source.writeSealedMessage('Pack the tent.');

  await ctx.source.stop();

  await seedTestSwappedRecordKey(ctx.source.sourceDir, ctx.source.log.deploymentKey, sequence);

  const status = await ctx.readStatus(sequence);

  expect(status).toBe('unreadable');
});
