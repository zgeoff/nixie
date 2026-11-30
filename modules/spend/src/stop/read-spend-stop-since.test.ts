import { expect, test } from 'bun:test';
import { buildSpendSeeder } from '../test-utils/build-spend-seeder';
import { startTestSpend } from '../test-utils/start-test-spend';
import { readSpendStopSince } from './read-spend-stop-since';

async function setupTest() {
  const spend = await startTestSpend();

  return { ...spend, seed: buildSpendSeeder(spend.context) };
}

test('it reads null while no stop stands', async () => {
  const ctx = await setupTest();
  const since = await readSpendStopSince(ctx.writer.db);

  expect(since).toBeNull();
});

test('it reads the time of a later trip once the earlier stop has cleared', async () => {
  const ctx = await setupTest();

  await ctx.seed.stop();
  await ctx.seed.stopCleared();

  ctx.clock.advance(60_000);

  const replacedAt = ctx.clock.now();

  await ctx.seed.stop();

  const since = await readSpendStopSince(ctx.writer.db);

  expect(since).toBe(replacedAt);
});

test('it reads null after the stop clears', async () => {
  const ctx = await setupTest();

  await ctx.seed.stop();
  await ctx.seed.stopCleared();

  const since = await readSpendStopSince(ctx.writer.db);

  expect(since).toBeNull();
});
