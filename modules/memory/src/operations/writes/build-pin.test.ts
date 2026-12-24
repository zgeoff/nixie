import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import type { SubjectID } from '@heynixie/kernel';
import { readDoneValue } from '../../test-utils/read-done.ts';
import { readRecalled } from '../../test-utils/read-recalled.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

test('it refuses a pin that would take the pinned items past their budget', async () => {
  const ctx = await startMemoryHost({ pinnedCoreTokens: 6 });

  await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Name is Robin',
    subject: 'owner',
    isPinned: true,
  });

  const dog = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Has a dog called Rex',
      subject: 'owner',
    }),
  );

  const pinned = await ctx.owner.act('memory.pin', {
    itemID: dog.itemID,
    version: 1,
    isPinned: true,
  });

  expect(pinned).toMatchObject({ kind: 'refused', refusal: { kind: 'pinned-full' } });
});

test('it shows you no words for the assistant when it refuses to pin an item it cannot read', async () => {
  const ctx = await startMemoryHost({});

  const rain = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const event = await ctx.store.withReadTransaction((tx) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log')
      .select('event_id')
      .where('subject_id', '=', rain.itemID)
      .executeTakeFirstOrThrow(),
  );

  await seedDamagedPayload(ctx.store, event.event_id);

  const pinned = await ctx.owner.act('memory.pin', {
    itemID: rain.itemID,
    version: 1,
    isPinned: true,
  });

  expect(pinned).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'damaged', message: expect.stringContaining('Robin can still forget it') },
    sentence: 'nixie cannot read the item. It can still be forgotten.',
  });
});

test('it weighs a pin against 3 pinned items in as many reads as 1, and an edit of one against the other 2', async () => {
  const ctx = await startMemoryHost({ pinnedCoreTokens: 12 });

  const remember = (text: string, isPinned: boolean) =>
    readDoneValue(
      ctx.owner.act('memory.remember', { ...ctx.labels, text, subject: 'owner', isPinned }),
    );

  // Pins an item past the budget, with how many reads the store ran for the refusal.
  const pinCounted = async (itemID: SubjectID<'memory.item'>) => {
    const statements = ctx.store.recordStatements();

    const result = await ctx.owner.act('memory.pin', {
      itemID,
      version: 1,
      isPinned: true,
    });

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
    itemID: last.itemID,
    version: 1,
    text: 'Is tall for his age',
  });

  expect([one.result, three.result, edited]).toMatchObject([
    { kind: 'refused', refusal: { message: expect.stringContaining('would hold 15 tokens') } },
    { kind: 'refused', refusal: { message: expect.stringContaining('would hold 20 tokens') } },
    { kind: 'refused', refusal: { message: expect.stringContaining('would hold 13 tokens') } },
  ]);

  expect(three.reads).toBe(one.reads);
});

test('it pins and unpins an item without changing its version', async () => {
  const ctx = await startMemoryHost();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Name is Robin', subject: 'owner' }),
  );

  await ctx.owner.act('memory.pin', { itemID: written.itemID, version: 1, isPinned: true });

  const pinned = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  await ctx.owner.act('memory.pin', { itemID: written.itemID, version: 1, isPinned: false });

  const unpinned = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  expect([readRecalled(pinned).items, readRecalled(unpinned).items]).toMatchObject([
    [{ version: 1, isPinned: true }],
    [{ version: 1, isPinned: false }],
  ]);
});

test('it refuses to pin a retired item', async () => {
  const ctx = await startMemoryHost();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Name is Robin', subject: 'owner' }),
  );

  await ctx.owner.act('memory.retire', { itemID: written.itemID, version: 1 });

  const pinned = await ctx.owner.act('memory.pin', {
    itemID: written.itemID,
    version: 1,
    isPinned: true,
  });

  expect(pinned).toMatchObject({ kind: 'refused', refusal: { kind: 'not-active' } });
});

test('it names no source for a pin, whose result holds no item text', async () => {
  const ctx = await startMemoryHost();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Name is Robin', subject: 'owner' }),
  );

  const pinned = await ctx.owner.act('memory.pin', {
    itemID: written.itemID,
    version: 1,
    isPinned: true,
  });

  expect(pinned).toMatchObject({ kind: 'done', sources: [] });
});

test('it unpins a retired item', async () => {
  const ctx = await startMemoryHost();

  const pinned = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Name is Robin',
      subject: 'owner',
      isPinned: true,
    }),
  );

  await ctx.owner.act('memory.retire', { itemID: pinned.itemID, version: 1 });

  const unpinned = await ctx.owner.act('memory.pin', {
    itemID: pinned.itemID,
    version: 1,
    isPinned: false,
  });

  expect(unpinned).toMatchObject({ kind: 'done' });
});
