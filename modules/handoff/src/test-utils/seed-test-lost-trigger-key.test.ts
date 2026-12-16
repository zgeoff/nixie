import { expect, test } from 'bun:test';
import { readTestTriggerRows } from './read-test-trigger-rows';
import { seedTestLostTriggerKey } from './seed-test-lost-trigger-key';
import { startTestSource } from './start-test-source';

async function setupTest() {
  return { source: await startTestSource() };
}

test('it removes the key a fired one-shot claimed', async () => {
  const ctx = await setupTest();
  const fired = await ctx.source.setReminder('Feed the starter.', '2027-03-09T00:01:00.000Z');

  ctx.source.clock.advance(120_000);

  await ctx.source.fire(fired);
  await ctx.source.stop();

  await seedTestLostTriggerKey(ctx.source.sourceDir, fired.key);

  const rows = await readTestTriggerRows(ctx.source.sourceDir);

  expect(rows.keys).not.toContain(`schedule\n${fired.key}`);
});
