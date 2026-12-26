import { expect, test } from 'bun:test';
import { readDoneValue } from '../../test-utils/read-done.ts';
import { readRecalled } from '../../test-utils/read-recalled.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';
import { cutRecalledItems } from './cut-recalled-items.ts';

async function setupTest() {
  const ctx = await startMemoryHost();

  return {
    ...ctx,
    remember: (text: string) =>
      readDoneValue(ctx.owner.act('memory.remember', { ...ctx.labels, text, subject: 'owner' })),
  };
}

test('it keeps the items that fit whole, and names the rest', async () => {
  const ctx = await setupTest();
  const first = await ctx.remember('Waters the ferns');
  const second = await ctx.remember('Feeds the birds');
  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [first.itemID, second.itemID] });

  const items = readRecalled(recalled).items;
  const cut = cutRecalledItems(items, JSON.stringify(items[0]).length + 10);

  expect(cut).toStrictEqual({ items: items.slice(0, 1), leftOut: [second.shortID] });
});

test('it gives up the oldest versions of a first item that is too long alone, and says how many', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('Waters the ferns');

  await readDoneValue(
    ctx.owner.act('memory.edit', { itemID: written.itemID, version: 1, text: 'Waters the ivy' }),
  );

  const recalled = await ctx.owner.act('memory.recall', {
    itemIDs: [written.itemID],
    includeHistory: true,
  });

  const items = readRecalled(recalled).items;
  const cut = cutRecalledItems(items, JSON.stringify(items[0]).length - 10);

  expect(cut).toMatchObject({
    items: [{ text: 'Waters the ivy', history: [{ version: 2 }], historyLeftOut: 1 }],
    leftOut: [],
  });
});

test('it counts an emoji once when fitting a recall', async () => {
  const ctx = await setupTest();
  const first = await ctx.remember('🌧'.repeat(80));
  const second = await ctx.remember('Feeds the birds');
  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [first.itemID, second.itemID] });

  const items = readRecalled(recalled).items;
  const cut = cutRecalledItems(items, [...JSON.stringify(items)].length);

  expect(cut.leftOut).toStrictEqual([]);
});
