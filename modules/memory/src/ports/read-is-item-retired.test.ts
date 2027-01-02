import { expect, test } from 'bun:test';
import { readDoneValue } from '../test-utils/read-done.ts';
import { startMemoryHost } from '../test-utils/start-memory-host.ts';

async function setupTest() {
  const host = await startMemoryHost();

  const item = await readDoneValue(
    host.owner.act('memory.remember', {
      ...host.labels,
      isSystem: true,
      text: 'The greenhouse vent opens at nine',
      gist: 'greenhouse vent hours',
      subject: 'owner',
    }),
  );

  return { ...host, itemID: item.itemID };
}

test('it says whether an item is retired', async () => {
  const ctx = await setupTest();
  const before = await ctx.readIsRetired('may-recall', ctx.itemID);

  await readDoneValue(ctx.owner.act('memory.retire', { itemID: ctx.itemID, version: 1 }));

  const after = await ctx.readIsRetired('may-recall', ctx.itemID);

  expect({ before, after }).toStrictEqual({ before: false, after: true });
});

test('it counts an item as retired from its end time on', async () => {
  const ctx = await setupTest();

  await readDoneValue(
    ctx.owner.act('memory.edit', {
      itemID: ctx.itemID,
      version: 1,
      until: ctx.clock.now() + 1000,
    }),
  );

  const before = await ctx.readIsRetired('may-recall', ctx.itemID);

  ctx.clock.advance(1000);

  const after = await ctx.readIsRetired('may-recall', ctx.itemID);

  expect({ before, after }).toStrictEqual({ before: false, after: true });
});

test('it tells an action that may not recall memory nothing of a retired item', async () => {
  const ctx = await setupTest();

  await readDoneValue(ctx.owner.act('memory.retire', { itemID: ctx.itemID, version: 1 }));

  const isRetired = await ctx.readIsRetired('may-not-recall', ctx.itemID);

  expect(isRetired).toBeFalse();
});
