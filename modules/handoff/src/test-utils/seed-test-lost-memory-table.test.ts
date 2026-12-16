import { expect, test } from 'bun:test';
import { readTestTriggerRows } from './read-test-trigger-rows';
import { seedTestLostMemoryTable } from './seed-test-lost-memory-table';
import { startTestSource } from './start-test-source';

async function setupTest() {
  return { source: await startTestSource() };
}

test('it removes the memory_item_keys table', async () => {
  const ctx = await setupTest();

  await ctx.source.stop();

  await seedTestLostMemoryTable(ctx.source.sourceDir);

  const rows = await readTestTriggerRows(ctx.source.sourceDir);

  expect(rows.tables).not.toContain('memory_item_keys');
});
