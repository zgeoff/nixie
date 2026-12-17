import { expect, test } from 'bun:test';
import { readDone, readDoneValue } from '../../test-utils/read-done.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

test('it refuses a pin that would take the pinned items past their budget', async () => {
  const ctx = await startMemoryHost({ pinnedCoreTokens: 6 });

  await ctx.owner.act('memory.remember', {
    text: 'Name is Robin',
    subject: 'owner',
    isPinned: true,
  });

  const dog = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Has a dog called Rex', subject: 'owner' }),
  );

  const pinned = await ctx.owner.act('memory.pin', {
    item: dog.itemID,
    version: 1,
    isPinned: true,
  });

  expect(pinned).toMatchObject({ kind: 'refused', refusal: { code: 'PINNED_CORE_FULL' } });
});

test('it pins and unpins an item without changing its version', async () => {
  const ctx = await startMemoryHost();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Name is Robin', subject: 'owner' }),
  );

  await ctx.owner.act('memory.pin', { item: written.itemID, version: 1, isPinned: true });

  const pinned = await ctx.owner.act('memory.recall', { items: [written.itemID] });

  await ctx.owner.act('memory.pin', { item: written.itemID, version: 1, isPinned: false });

  const unpinned = await ctx.owner.act('memory.recall', { items: [written.itemID] });

  expect([readDone(pinned).items, readDone(unpinned).items]).toMatchObject([
    [{ version: 1, isPinned: true }],
    [{ version: 1, isPinned: false }],
  ]);
});

test('it refuses to pin a retired item', async () => {
  const ctx = await startMemoryHost();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Name is Robin', subject: 'owner' }),
  );

  await ctx.owner.act('memory.retire', { item: written.itemID, version: 1 });

  const pinned = await ctx.owner.act('memory.pin', {
    item: written.itemID,
    version: 1,
    isPinned: true,
  });

  expect(pinned).toMatchObject({ kind: 'refused', refusal: { code: 'NOT_ACTIVE' } });
});

test('it names no source for a pin, whose result holds no item text', async () => {
  const ctx = await startMemoryHost();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Name is Robin', subject: 'owner' }),
  );

  const pinned = await ctx.owner.act('memory.pin', {
    item: written.itemID,
    version: 1,
    isPinned: true,
  });

  expect(pinned).toMatchObject({ kind: 'done', sources: [] });
});
