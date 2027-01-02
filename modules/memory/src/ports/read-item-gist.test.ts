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

  return { ...host, item };
}

test.each([
  ['a card', 'card', 'greenhouse vent hours'],
  ['an action that may recall memory', 'may-recall', 'greenhouse vent hours'],
  ['an action that may not', 'may-not-recall', null],
] as const)('it answers %s', async (_, reader, expected) => {
  const ctx = await setupTest();
  const gist = await ctx.readGist(reader, ctx.item.itemID);

  expect(gist).toBe(expected);
});

test("it gives no gist for another record's reference that holds the ID of an item", async () => {
  const ctx = await setupTest();
  const gist = await ctx.readGist('may-recall', ctx.item.itemID, 'notebook.note');

  expect(gist).toBeNull();
});

test('it gives the gist of the newest version', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.edit', {
    itemID: ctx.item.itemID,
    version: 1,
    gist: 'vent hours in winter',
  });

  const gist = await ctx.readGist('card', ctx.item.itemID);

  expect(gist).toBe('vent hours in winter');
});

test('it gives no gist for a forgotten item', async () => {
  const ctx = await setupTest();

  await readDoneValue(
    ctx.owner.act('memory.forget', {
      items: [{ itemID: ctx.item.itemID, version: 1, state: 'active' }],
    }),
  );

  const gist = await ctx.readGist('card', ctx.item.itemID);

  expect(gist).toBeNull();
});
