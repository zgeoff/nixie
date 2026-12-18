import { expect, test } from 'bun:test';
import type { SubjectID } from '@heynixie/kernel';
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

test('it weighs a pin against 3 pinned items in as many reads as 1, and an edit of one against the other 2', async () => {
  const ctx = await startMemoryHost({ pinnedCoreTokens: 12 });

  const remember = (text: string, isPinned: boolean) =>
    readDoneValue(ctx.owner.act('memory.remember', { text, subject: 'owner', isPinned }));

  // Pins an item past the budget, with how many reads the store ran for the refusal.
  const pinCounted = async (itemID: SubjectID<'memory.item'>) => {
    const statements = ctx.store.recordStatements();

    const result = await ctx.owner.act('memory.pin', { item: itemID, version: 1, isPinned: true });

    const reads = statements.filter((statement) => statement.sql.startsWith('select'));

    return { result, reads: reads.length };
  };

  const walk = await remember('Walks the long way home along the river', false);

  await remember('Likes tea at four', true);

  const one = await pinCounted(walk.itemID);

  await remember('Has a cat', true);

  const last = await remember('Is tall', true);
  const three = await pinCounted(walk.itemID);

  const edited = await ctx.owner.act('memory.edit', {
    item: last.itemID,
    version: 1,
    text: 'Is tall for his age',
  });

  expect([one.result, three.result, edited]).toMatchObject([
    { kind: 'refused', refusal: { message: expect.stringContaining('needs 15 tokens') } },
    { kind: 'refused', refusal: { message: expect.stringContaining('needs 20 tokens') } },
    { kind: 'refused', refusal: { message: expect.stringContaining('needs 13 tokens') } },
  ]);

  expect(three.reads).toBe(one.reads);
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
