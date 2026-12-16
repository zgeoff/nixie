import { expect, test } from 'bun:test';
import { readTestTriggerRows } from './read-test-trigger-rows';
import { seedTestLostReminderVersion } from './seed-test-lost-reminder-version';
import { startTestSource } from './start-test-source';

async function setupTest() {
  return { source: await startTestSource() };
}

test('it removes the version a reminder names', async () => {
  const ctx = await setupTest();
  const pending = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');

  await ctx.source.stop();

  await seedTestLostReminderVersion(ctx.source.sourceDir, pending.hash);

  const rows = await readTestTriggerRows(ctx.source.sourceDir);

  expect(rows.versions).not.toContain(pending.hash);
});
