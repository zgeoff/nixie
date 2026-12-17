import { expect, test } from 'bun:test';
import { seedTestSwappedRecordKey } from '../test-utils/seed-test-swapped-record-key';
import { startTestSource } from '../test-utils/start-test-source';
import { readDamagedRecord } from './read-damaged-record';
import { withDataFiles } from './with-data-files';

async function setupTest() {
  const source = await startTestSource();

  return {
    source,
    readDamaged: () =>
      withDataFiles(source.sourceDir, (reader) =>
        readDamagedRecord({ writer: reader, deploymentKey: source.log.deploymentKey }),
      ),
  };
}

test('it finds none when every record decrypts', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessage('Pack the tent.');
  await ctx.source.stop();

  const damaged = await ctx.readDamaged();

  expect(damaged).toBeNull();
});

test('it finds none when the only sealed record was forgotten', async () => {
  const ctx = await setupTest();
  const sequence = await ctx.source.writeSealedMessage('Pack the tent.');

  await ctx.source.forget(sequence);
  await ctx.source.stop();

  const damaged = await ctx.readDamaged();

  expect(damaged).toBeNull();
});

test('it names a record whose text does not decrypt with its own key', async () => {
  const ctx = await setupTest();
  const sequence = await ctx.source.writeSealedMessage('Pack the tent.');

  await ctx.source.stop();

  await seedTestSwappedRecordKey(ctx.source.sourceDir, ctx.source.log.deploymentKey, sequence);

  const damaged = await ctx.readDamaged();

  expect(damaged).toBe(sequence);
});

test('it names a damaged record past the first page of 500', async () => {
  const ctx = await setupTest();

  await ctx.source.writeSealedMessages(
    Array.from({ length: 500 }, (_, index) => `Note ${String(index)}`),
  );

  const sequence = await ctx.source.writeSealedMessage('Pack the tent.');

  await ctx.source.stop();

  await seedTestSwappedRecordKey(ctx.source.sourceDir, ctx.source.log.deploymentKey, sequence);

  const damaged = await ctx.readDamaged();

  expect(damaged).toBe(sequence);
});
