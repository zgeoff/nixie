import { expect, test } from 'bun:test';
import { toItemID } from '../../items/to-item-id.ts';
import { readAskedID, readDoneValue } from '../../test-utils/read-done.ts';
import { readRecalled } from '../../test-utils/read-recalled.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

async function setupTest() {
  const ctx = await startMemoryHost({ startMs: 1_000_000, asksBeforeAssistantChanges: true });

  return {
    ...ctx,
    remember: (text: string, until?: number) =>
      readDoneValue(
        ctx.owner.act('memory.remember', {
          ...ctx.labels,
          text,
          subject: 'owner',
          ...(until === undefined ? {} : { until }),
        }),
      ),

    // The one item that memory holds, as a recall with its history shows it.
    readItem: async () => {
      const recalled = await ctx.owner.act('memory.recall', {
        includeRetired: true,
        includeHistory: true,
      });

      return readRecalled(recalled).items[0];
    },
  };
}

test('it says that you approved the words on a card, until new words come without one', async () => {
  const ctx = await setupTest();

  const asked = await ctx.assistant.act('memory.remember', {
    ...ctx.labels,
    text: 'Likes rain',
    subject: 'owner',
  });

  await ctx.approve(readAskedID(asked));

  const approved = await ctx.readItem();

  const itemID = approved?.itemID ?? toItemID('');

  await readDoneValue(ctx.owner.act('memory.edit', { itemID, version: 1, topic: 'Weather' }));

  const moved = await ctx.readItem();

  await readDoneValue(ctx.owner.act('memory.edit', { itemID, version: 2, text: 'Likes snow' }));

  const rewritten = await ctx.readItem();

  expect([approved, moved, rewritten].map((item) => item?.isApproved)).toStrictEqual([
    true,
    true,
    false,
  ]);
});

test('it keeps the approval of the words when a restore drops an end time that passed', async () => {
  const ctx = await setupTest();

  const asked = await ctx.assistant.act('memory.remember', {
    ...ctx.labels,
    text: 'Likes rain',
    subject: 'owner',
    until: 1_030_000,
  });

  await ctx.approve(readAskedID(asked));

  const approved = await ctx.readItem();

  const itemID = approved?.itemID ?? toItemID('');

  ctx.clock.advance(30_000);

  await ctx.runWorker('memory.lapse');

  await readDoneValue(ctx.owner.act('memory.restore', { itemID, version: 1 }));

  const restored = await ctx.readItem();

  expect(restored).toMatchObject({ version: 2, isApproved: true });
});

test('it dates an edit by the last change of the words or the end time, and not by a move of the topic', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('Likes rain');

  ctx.clock.advance(1000);

  await readDoneValue(
    ctx.owner.act('memory.edit', { itemID: written.itemID, version: 1, topic: 'Weather' }),
  );

  const moved = await ctx.readItem();

  await readDoneValue(
    ctx.owner.act('memory.edit', { itemID: written.itemID, version: 2, text: 'Likes snow' }),
  );

  ctx.clock.advance(1000);

  await readDoneValue(
    ctx.owner.act('memory.edit', { itemID: written.itemID, version: 3, topic: 'Sky' }),
  );

  const rewritten = await ctx.readItem();

  expect([moved, rewritten]).toMatchObject([
    { createdAtMs: 1_000_000, editedAtMs: 1_000_000 },
    { createdAtMs: 1_000_000, editedAtMs: 1_001_000 },
  ]);
});

test('it shows no edit of an item that lapsed and was restored', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('The plumber comes on Friday', 1_030_000);

  ctx.clock.advance(30_000);

  await ctx.runWorker('memory.lapse');

  await readDoneValue(ctx.owner.act('memory.restore', { itemID: written.itemID, version: 1 }));

  const restored = await ctx.readItem();

  expect(restored).toMatchObject({
    wordsVersion: 2,
    createdAtMs: 1_000_000,
    editedAtMs: 1_000_000,
  });
});

test('it gives when an item was retired, restored and ended by its end time, beside its versions', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('The plumber comes on Friday', 1_030_000);

  const reference = { itemID: written.itemID, version: 1 };

  ctx.clock.advance(1000);

  await readDoneValue(ctx.owner.act('memory.retire', reference));

  ctx.clock.advance(1000);

  await readDoneValue(ctx.owner.act('memory.restore', reference));
  await readDoneValue(ctx.owner.act('memory.pin', { ...reference, isPinned: true }));

  ctx.clock.advance(28_000);

  await ctx.runWorker('memory.lapse');

  const item = await ctx.readItem();

  expect({ versions: item?.history?.length, changes: item?.stateChanges }).toStrictEqual({
    versions: 1,
    changes: [
      { kind: 'retired', version: 1, atMs: 1_001_000, actorID: 'owner' },
      { kind: 'restored', version: 1, atMs: 1_002_000, actorID: 'owner' },
      { kind: 'lapsed', version: 1, atMs: 1_030_000, actorID: expect.any(String) },
    ],
  });
});

test('it leaves the changes of state out of a recall that asks for no history', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('Likes rain');

  await readDoneValue(ctx.owner.act('memory.retire', { itemID: written.itemID, version: 1 }));

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  expect(readRecalled(recalled).items[0]).not.toHaveProperty('stateChanges');
});
