import { expect, test } from 'bun:test';
import { readTestTriggerRows } from './read-test-trigger-rows';
import { seedTestRearmedDefinition } from './seed-test-rearmed-definition';
import { startTestSource } from './start-test-source';

async function setupTest() {
  return { source: await startTestSource() };
}

test('it gives a retired definition its hash back', async () => {
  const ctx = await setupTest();
  const fired = await ctx.source.setReminder('Feed the starter.', '2027-03-09T00:01:00.000Z');

  ctx.source.clock.advance(120_000);

  await ctx.source.fire(fired);
  await ctx.source.stop();

  await seedTestRearmedDefinition(ctx.source.sourceDir, fired.definitionID, fired.hash);

  const rows = await readTestTriggerRows(ctx.source.sourceDir);

  expect(rows.definitions.get(fired.definitionID)).toBe(fired.hash);
});
