import { expect, test } from 'bun:test';
import { readTestTriggerRows } from './read-test-trigger-rows';
import { seedTestLostTriggerDefinition } from './seed-test-lost-trigger-definition';
import { startTestSource } from './start-test-source';

async function setupTest() {
  return { source: await startTestSource() };
}

test('it removes the trigger definition of a reminder', async () => {
  const ctx = await setupTest();
  const pending = await ctx.source.setReminder('Unload the kiln.', '2027-03-09T00:05:00.000Z');

  await ctx.source.stop();

  await seedTestLostTriggerDefinition(ctx.source.sourceDir, pending.definitionID);

  const rows = await readTestTriggerRows(ctx.source.sourceDir);

  expect(rows.definitions.has(pending.definitionID)).toBeFalse();
});
