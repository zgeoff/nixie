import { expect, test } from 'bun:test';
import { openLocalKeyRing } from '@heynixie/events';
import { seedHistory, seedStaleProjections } from '@heynixie/events/test-utils';
import { createTestIDs } from '@heynixie/kernel/test-utils';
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

test.each([
  {
    name: 'keeps your approval when only the end time changes',
    change: { until: 1_030_000 },
    is: true,
  },
  { name: 'keeps your approval when the topic moves', change: { topic: 'Sky' }, is: true },
  { name: 'drops it when new words need no card', change: { text: 'Likes snow' }, is: false },
])('it $name', async (row) => {
  const ctx = await setupTest();

  const asked = await ctx.assistant.act('memory.remember', {
    ...ctx.labels,
    text: 'Likes rain',
    subject: 'owner',
  });

  await ctx.approve(readAskedID(asked));

  const approved = await ctx.readItem();

  const itemID = approved?.itemID ?? toItemID('');

  await readDoneValue(ctx.owner.act('memory.edit', { itemID, version: 1, ...row.change }));

  const edited = await ctx.readItem();

  expect(edited?.isApproved).toBe(row.is);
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

  expect([restored?.version, restored?.isApproved]).toStrictEqual([2, true]);
});

test('it shows no edit of an item whose topic alone moved', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('Likes rain');

  ctx.clock.advance(1000);

  await readDoneValue(
    ctx.owner.act('memory.edit', { itemID: written.itemID, version: 1, topic: 'Weather' }),
  );

  const moved = await ctx.readItem();

  expect([moved?.version, moved?.editedAtMs]).toStrictEqual([2, 1_000_000]);
});

test('it keeps the date of the last edit of the words when the topic moves later', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('Likes rain');

  ctx.clock.advance(1000);

  await readDoneValue(
    ctx.owner.act('memory.edit', { itemID: written.itemID, version: 1, text: 'Likes snow' }),
  );

  ctx.clock.advance(1000);

  await readDoneValue(
    ctx.owner.act('memory.edit', { itemID: written.itemID, version: 2, topic: 'Sky' }),
  );

  const moved = await ctx.readItem();

  expect([moved?.version, moved?.editedAtMs]).toStrictEqual([3, 1_001_000]);
});

test('it shows no edit of an item that lapsed and was restored', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('The plumber comes on Friday', 1_030_000);

  ctx.clock.advance(30_000);

  await ctx.runWorker('memory.lapse');

  await readDoneValue(ctx.owner.act('memory.restore', { itemID: written.itemID, version: 1 }));

  const restored = await ctx.readItem();

  expect([restored?.version, restored?.editedAtMs]).toStrictEqual([2, 1_000_000]);
});

test('it gives when an item was retired, restored and ended by its end time, beside its versions', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('The plumber comes on Friday', 1_030_000);

  const reference = { itemID: written.itemID, version: 1 };

  ctx.clock.advance(1000);

  await readDoneValue(ctx.owner.act('memory.retire', reference));

  ctx.clock.advance(1000);

  await readDoneValue(ctx.owner.act('memory.restore', reference));

  ctx.clock.advance(58_000);

  await ctx.runWorker('memory.lapse');

  const item = await ctx.readItem();

  expect({ versions: item?.history?.length, changes: item?.stateChanges }).toStrictEqual({
    versions: 1,
    changes: [
      { kind: 'retired', version: 1, atMs: 1_001_000, actorID: 'owner' },
      { kind: 'restored', version: 1, atMs: 1_002_000, actorID: 'owner' },
      { kind: 'lapsed', version: 1, atMs: 1_030_000, actorID: 'system/memory' },
    ],
  });
});

test('it keeps an explicit historical lapse without giving news or guessing from the actor', async () => {
  const ctx = await setupTest();
  const ended = await ctx.remember('The shed is reserved.', 1_030_000);
  const retired = await ctx.remember('The rain barrel needs a lid.');

  const turn = {
    threadID: 'thread-1',
    opens: false,
    text: 'Hello',
    given: [],
  };

  const before = await readDoneValue(ctx.assistant.act('memory.context', turn));

  const ids = createTestIDs();

  const writer = {
    keyRing: openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 1)),
    ids: { uuid: () => `import-${ids.uuid()}` },
  };

  await ctx.store.withWriteTransaction((tx) =>
    seedHistory(tx, writer, [
      {
        eventID: 'shed-ended',
        atMs: 1_060_000,
        actorID: 'system/clock',
        kind: 'memory.item-retired',
        subject: { type: 'memory.item', id: ended.itemID },
        clear: { versions: { change: 'retire', version: 1 }, memory: { lapse: true } },
        content: { kind: 'present', payload: {} },
      },
      {
        eventID: 'barrel-retired',
        atMs: 1_070_000,
        actorID: 'system/barrel',
        kind: 'memory.item-retired',
        subject: { type: 'memory.item', id: retired.itemID },
        clear: { versions: { change: 'retire', version: 1 }, memory: {} },
        content: { kind: 'present', payload: {} },
      },
    ]),
  );

  await seedStaleProjections(ctx.store);

  const restarted = await ctx.restart();

  const recalled = await restarted.owner.act('memory.recall', {
    itemIDs: [ended.itemID, retired.itemID],
    includeRetired: true,
    includeHistory: true,
  });

  const context = await readDoneValue(
    restarted.assistant.act('memory.context', { ...turn, toldSeq: before.seq }),
  );

  expect({
    changes: readRecalled(recalled).items.map((item) => item.stateChanges),
    news: context.news,
    seq: context.seq,
  }).toStrictEqual({
    changes: [
      [{ kind: 'lapsed', version: 1, atMs: 1_030_000, actorID: 'system/clock' }],
      [{ kind: 'retired', version: 1, atMs: 1_070_000, actorID: 'system/barrel' }],
    ],
    news: [],
    seq: before.seq,
  });
});

test('it leaves the changes of state out of a recall that asks for no history', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('Likes rain');

  await readDoneValue(ctx.owner.act('memory.retire', { itemID: written.itemID, version: 1 }));

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  expect(readRecalled(recalled).items[0]).not.toHaveProperty('stateChanges');
});
