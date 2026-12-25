import { expect, test } from 'bun:test';
import { readDoneValue } from '../test-utils/read-done.ts';
import { startMemoryHost } from '../test-utils/start-memory-host.ts';

async function setupTest() {
  const host = await startMemoryHost();

  const item = await readDoneValue(
    host.owner.act('memory.remember', {
      ...host.labels,
      text: 'The greenhouse vent opens at nine',
      gist: 'greenhouse vent hours',
      subject: 'owner',
    }),
  );

  return { ...host, item };
}

test('it gives the owner the whole text of an item, and nobody else', async () => {
  const ctx = await setupTest();
  const toOwner = await ctx.describeItem('owner', ctx.item.itemID);
  const toAssistant = await ctx.describeItem('assistant', ctx.item.itemID);

  expect({ toOwner, toAssistant }).toStrictEqual({
    toOwner: 'The greenhouse vent opens at nine',
    toAssistant: null,
  });
});

test('it gives the text of a retired item too', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.retire', { itemID: ctx.item.itemID, version: 1 });

  const text = await ctx.describeItem('owner', ctx.item.itemID);

  expect(text).toBe('The greenhouse vent opens at nine');
});

test('it gives no text for a forgotten item', async () => {
  const ctx = await setupTest();

  await readDoneValue(
    ctx.owner.act('memory.forget', {
      items: [{ itemID: ctx.item.itemID, version: 1, state: 'active' }],
    }),
  );

  const text = await ctx.describeItem('owner', ctx.item.itemID);

  expect(text).toBeNull();
});

test('it gives no text for an item whose words no longer open', async () => {
  const ctx = await setupTest();

  await ctx.damage(ctx.item.itemID);

  const text = await ctx.describeItem('owner', ctx.item.itemID);

  expect(text).toBeNull();
});

test('it never counts as the item coming up', async () => {
  const ctx = await setupTest();

  await ctx.describeItem('owner', ctx.item.itemID);

  const log = await ctx.readOpenedLog();

  expect(log.map((event) => event.envelope.kind)).not.toContain('memory.surfaced');
});
