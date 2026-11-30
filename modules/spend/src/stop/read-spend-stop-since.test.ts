import { expect, test } from 'bun:test';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { spendStopClearedCodec } from '../record/spend-stop-cleared-codec';
import { buildSpendSeeder } from '../test-utils/build-spend-seeder';
import { startTestSpend } from '../test-utils/start-test-spend';
import { readSpendStopSince } from './read-spend-stop-since';

async function setupTest() {
  const spend = await startTestSpend();

  return { ...spend, seed: buildSpendSeeder(spend) };
}

test('it reads null while no stop stands', async () => {
  const ctx = await setupTest();
  const since = await readSpendStopSince(ctx.writer.db);

  expect(since).toBeNull();
});

test('it reads the time of the record that set the stop, and the time of a later trip that replaces it', async () => {
  const ctx = await setupTest();

  await ctx.seed.stop();

  ctx.clock.advance(60_000);

  const replacedAt = ctx.clock.now();

  await ctx.seed.stop();

  const since = await readSpendStopSince(ctx.writer.db);

  expect(since).toBe(replacedAt);
});

test('it reads null after the stop clears', async () => {
  const ctx = await setupTest();

  await ctx.seed.stop();

  await withWriteTransaction(ctx.writer, (tx) =>
    writeRecordsInTransaction(tx, ctx.log, [
      {
        kind: 'spend.stop_cleared',
        definitions: { snapshotHash: 'sha256:test' },
        payload: spendStopClearedCodec.encode({ reason: 'reset' }),
      },
    ]),
  );

  const since = await readSpendStopSince(ctx.writer.db);

  expect(since).toBeNull();
});
