import { expect, test } from 'bun:test';
import { readDoneValue } from '../../test-utils/read-done.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

test('it finds the active items that match a query, each with its text', async () => {
  const ctx = await startMemoryHost();

  const active = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Waters the ferns first', subject: 'owner' }),
  );

  const retired = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'The ferns stand by the door', subject: 'owner' }),
  );

  await ctx.owner.act('memory.remember', { text: 'The roses need shade', subject: 'owner' });
  await ctx.owner.act('memory.retire', { itemID: retired.itemID, version: 1 });

  const found = await ctx.readMatchingItems('ferns');

  expect(found).toStrictEqual([
    { subject: { type: 'memory.item', id: active.itemID }, words: 'Waters the ferns first' },
  ]);
});

test('it finds 10 items at most', async () => {
  const ctx = await startMemoryHost();

  for (let count = 1; count <= 11; count += 1) {
    await ctx.owner.act('memory.remember', {
      text: `Watered the ferns ${String(count)} times`,
      subject: 'owner',
    });
  }

  const found = await ctx.readMatchingItems('ferns');

  expect(found).toHaveLength(10);
});
