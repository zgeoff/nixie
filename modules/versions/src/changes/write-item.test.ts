import { expect, test } from 'bun:test';
import { getApplied } from '../test-utils/get-applied.ts';
import { stageGarden } from '../test-utils/stage-garden.ts';

async function setupTest() {
  const garden = await stageGarden();

  await garden.start();

  return garden;
}

test('it writes a new item that holds the flags it starts with', async () => {
  const ctx = await setupTest();

  const written = await ctx.change({
    kind: 'write',
    body: { name: 'herbs', plants: ['basil'] },
    flags: ['watered', 'watered'],
  });

  expect(getApplied(written).item.flags).toStrictEqual(['watered']);
});

test('it retires an item when it undoes a write that set flags, and keeps the flags', async () => {
  const ctx = await setupTest();

  const written = await ctx.change({
    kind: 'write',
    body: { name: 'herbs', plants: ['basil'] },
    flags: ['watered'],
  });

  const first = getApplied(written);

  const undone = await ctx.change({ kind: 'undo', changeID: first.changeID });

  expect(undone).toStrictEqual({
    kind: 'applied',
    changeID: expect.any(String),
    item: { ...first.item, state: 'retired' },
  });
});

test('it keeps the flags an item started with when it rebuilds its tables from the log', async () => {
  const ctx = await setupTest();

  const written = await ctx.change({
    kind: 'write',
    body: { name: 'herbs', plants: ['basil'] },
    flags: ['shaded'],
  });

  await ctx.restart();

  const flagged = await ctx.list({ flag: 'shaded' });

  expect(flagged.map((head) => head.item.id)).toStrictEqual([getApplied(written).item.item.id]);
});
