import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import {
  seedAlteredClear,
  seedDamagedClear,
  seedDamagedPayload,
  seedStaleProjections,
} from '@heynixie/events/test-utils';
import { forgetAndReadTraces } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import { readDone, readDoneValue } from '../../test-utils/read-done.ts';
import { readRecalled } from '../../test-utils/read-recalled.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';
import type { MemoryHostOptions } from '../../test-utils/start-memory-host.ts';

async function setupTest(options: MemoryHostOptions = {}) {
  const memoryHost = await startMemoryHost({ startMs: 1_000_000, ...options });

  return {
    ...memoryHost,
    readInventory: async () => {
      const active = await readDoneValue(
        memoryHost.owner.act('memory.list', { state: 'active', includeInventory: true }),
      );

      const retired = await readDoneValue(
        memoryHost.owner.act('memory.list', { state: 'retired', includeInventory: true }),
      );

      invariant(
        active.inventory !== undefined && retired.inventory !== undefined,
        'the lists include their inventories',
      );

      return { active: active.inventory, retired: retired.inventory };
    },

    // Every event of the item, in the order it was written, with whether its words are gone.
    readItemEvents: (itemID: string) =>
      memoryHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select(['event_id', 'erased', 'payload'])
          .where('subject_type', '=', MEMORY_ITEM_TYPE)
          .where('subject_id', '=', itemID)
          .where('kind', 'like', 'memory.%')
          .orderBy('seq')
          .execute(),
      ),
  };
}

test('it erases both versions and removes the item from recall, search and notices', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      text: 'Hides the spare key under the heron statue',
      subject: 'owner',
    }),
  );

  await ctx.assistant.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Hides the spare key under the stone heron',
  });

  const forgotten = await ctx.owner.act('memory.forget', {
    items: [{ itemID: written.itemID, version: 2, state: 'active' }],
  });

  const named = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });
  const searched = await ctx.assistant.act('memory.recall', { query: 'heron' });
  const notices = await ctx.owner.act('memory.notices', {});

  expect(readDone(forgotten)).toStrictEqual({ kind: 'forgotten', itemIDs: [written.itemID] });

  expect({
    named: readDone(named),
    searched: readRecalled(searched).items,
    notices: readDone(notices).notices,
    original: await ctx.readKindPayloads('memory.item-written'),
    edit: await ctx.readKindPayloads('memory.item-edited'),
  }).toStrictEqual({
    named: { kind: 'recalled', items: [], missing: [written.itemID], after: null },
    searched: [],
    notices: [],
    original: [{ kind: 'erased', why: 'forget', erasedAtMs: expect.any(Number) }],
    edit: [{ kind: 'erased', why: 'forget', erasedAtMs: expect.any(Number) }],
  });
});

test('it keeps the earlier recall result after restart but omits the forgotten item from a new recall', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      isSystem: true,
      text: 'Likes rain',
      subject: 'owner',
    }),
  );

  const earlier = await ctx.assistant.act('memory.recall', { itemIDs: [written.itemID] });

  invariant(earlier.kind === 'done', 'the first recall succeeded');

  const before = await ctx.readActionPayloads(earlier.actionID);

  await ctx.owner.act('memory.forget', {
    items: [{ itemID: written.itemID, version: 1, state: 'active' }],
  });

  const restarted = await ctx.restart();
  const named = await restarted.owner.act('memory.recall', { itemIDs: [written.itemID] });
  const after = await restarted.readActionPayloads(earlier.actionID);

  expect(readRecalled(earlier).items.map((item) => item.text)).toStrictEqual(['Likes rain']);
  expect(before.settled?.kind).toBe('present');
  expect(after.settled).toStrictEqual(before.settled);
  expect(readRecalled(named).missing).toStrictEqual([written.itemID]);
});

test('it keeps an item whose cited source was forgotten, and shows the source as forgotten', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      text: 'Cycles to work',
      subject: 'owner',
      sourceIDs: [letter],
    }),
  );

  await ctx.forgetLetter(letter);

  await seedStaleProjections(ctx.store);

  const restarted = await ctx.restart();
  const named = await restarted.owner.act('memory.recall', { itemIDs: [written.itemID] });
  const notices = await restarted.owner.act('memory.notices', {});

  expect({
    item: readRecalled(named).items.map((item) => [item.text, item.sources]),
    notice: readDone(notices).notices.map((notice) => 'sources' in notice && notice.sources),
  }).toStrictEqual({
    item: [['Cycles to work', [{ source: letter, isForgotten: true, words: null }]]],
    notice: [[{ source: letter, isForgotten: true, words: null }]],
  });
});

test('it refuses to remember an item that cites forgotten sources, counting them and naming no ID', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeLetter();
  const second = await ctx.writeLetter();

  await ctx.forgetLetter(first);
  await ctx.forgetLetter(second);

  const written = await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Cycles to work',
    subject: 'owner',
    sourceIDs: [first, second],
  });

  expect(written).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'unknown-source',
      message:
        'sourceIDs names 2 records that are unknown or forgotten. Set sourceIDs only to IDs the conversation or a tool result shows.',
    },
  });
});

test('it refuses to forget from a version that is no longer current, and names the item', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Likes heavy rain',
  });

  const forgotten = await ctx.owner.act('memory.forget', {
    items: [{ itemID: written.itemID, version: 1, state: 'active' }],
  });

  expect(forgotten).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'stale-items', items: [written.itemID] },
  });
});

test.each([
  { damaged: 'words', seed: seedDamagedPayload, warning: {} },
  { damaged: 'clear fields', seed: seedDamagedClear, warning: {} },
  { damaged: 'facts', seed: seedAlteredClear, warning: {} },
])('it forgets every version of an item whose current one has damaged $damaged', async (row) => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  await ctx.owner.act('memory.edit', { itemID: written.itemID, version: 1, text: 'Likes snow' });

  const events = await ctx.readItemEvents(written.itemID);

  await row.seed(ctx.store, events.at(-1)?.event_id ?? '');

  const forgotten = await ctx.owner.act('memory.forget', {
    items: [{ itemID: written.itemID, version: 2, state: 'active' }],
  });

  const left = await ctx.readItemEvents(written.itemID);

  expect({ forgotten: readDone(forgotten), left }).toStrictEqual({
    forgotten: { kind: 'forgotten', itemIDs: [written.itemID], ...row.warning },
    left: events.map((event) => ({ event_id: event.event_id, erased: 1, payload: null })),
  });
});

test('it shows a forgotten item with damaged clear fields as missing, before and after a rebuild', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const [event] = await ctx.readItemEvents(written.itemID);

  await seedDamagedClear(ctx.store, event?.event_id ?? 'missing');

  await ctx.owner.act('memory.forget', {
    items: [{ itemID: written.itemID, version: 1, state: 'active' }],
  });

  const live = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  await seedStaleProjections(ctx.store);

  const restarted = await ctx.restart();
  const rebuilt = await restarted.owner.act('memory.recall', { itemIDs: [written.itemID] });

  expect([readDone(live), readDone(rebuilt)]).toStrictEqual([
    { kind: 'recalled', items: [], missing: [written.itemID], after: null },
    { kind: 'recalled', items: [], missing: [written.itemID], after: null },
  ]);
});

test('it forgets several items in one action, and none when one of them changed', async () => {
  const ctx = await setupTest();

  const first = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const second = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes snow', subject: 'owner' }),
  );

  await ctx.owner.act('memory.retire', { itemID: second.itemID, version: 1 });

  const shown = { itemID: first.itemID, version: 1, state: 'active' as const };

  const stale = await ctx.owner.act('memory.forget', {
    items: [shown, { itemID: second.itemID, version: 1, state: 'active' }],
  });

  const kept = await ctx.owner.act('memory.recall', { itemIDs: [first.itemID, second.itemID] });

  const forgotten = await ctx.owner.act('memory.forget', {
    items: [shown, { itemID: second.itemID, version: 1, state: 'retired' }],
  });

  expect({
    stale,
    kept: readRecalled(kept).items.length,
    forgotten: readDone(forgotten),
  }).toStrictEqual({
    stale: expect.objectContaining({
      refusal: expect.objectContaining({ kind: 'stale-items', items: [second.itemID] }),
    }),
    kept: 2,
    forgotten: { kind: 'forgotten', itemIDs: [first.itemID, second.itemID] },
  });
});

test('it forgets every fact for a caller that sends only all', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' });
  await ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes snow', subject: 'owner' });

  const forgotten = await ctx.owner.act('memory.forget', { all: true });

  expect(readDone(forgotten).itemIDs).toHaveLength(2);
});

test('it forgets the oldest item of everything, and counts those left', async () => {
  const ctx = await setupTest();

  const first = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  await ctx.owner.act('memory.retire', { itemID: first.itemID, version: 1 });

  ctx.clock.advance(1);

  await ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes snow', subject: 'owner' });

  const forgotten = await ctx.owner.act('memory.forget', { all: true, startedAtMs: null });

  expect(readDone(forgotten)).toStrictEqual({
    kind: 'forgotten',
    itemIDs: [first.itemID],
    left: { items: 1, startedAtMs: 1_000_001 },
  });
});

test('it keeps what it remembered after a forget of everything began', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' });
  await ctx.owner.act('memory.forget', { all: true, startedAtMs: null });

  ctx.clock.advance(1);

  await ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes snow', subject: 'owner' });

  const forgotten = await ctx.owner.act('memory.forget', { all: true, startedAtMs: 1_000_000 });

  expect(readDone(forgotten)).toStrictEqual({
    kind: 'forgotten',
    itemIDs: [],
    left: { items: 0, startedAtMs: 1_000_000 },
  });
});

test('it forgets everything in memory, and leaves earlier activity intact', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      text: 'Keeps a marmalade cat',
      gist: 'marmalade cat',
      subject: 'owner',
      triggers: ['marmalade cat'],
    }),
  );

  await ctx.assistant.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Keeps two cats, one a marmalade cat',
  });

  await ctx.assistant.act('memory.recall', { query: 'marmalade', includeHistory: true });

  await ctx.assistant.act('memory.context', {
    threadID: 'thread-1',
    opens: true,
    text: 'hello',
    given: [],
  });

  await ctx.owner.act('memory.list', { state: 'active', includeHistory: true });

  const traces = await forgetAndReadTraces(ctx, {
    words: 'marmalade',
    forget: () => ctx.owner.act('memory.forget', { all: true }),
  });

  expect(traces.after).toContain('log: kernel.action-settled');
  expect(traces.after.filter((place) => !place.startsWith('log: kernel.'))).toStrictEqual([]);
});

test('it keeps the topic in earlier results for a forgotten item in a list of topics or in a refused move', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      text: 'Sees the vet in June',
      subject: 'owner',
      topic: 'Pets/The marmalade cat at the vet',
    }),
  );

  await ctx.assistant.act('memory.recall', { topics: true });

  await ctx.assistant.act('memory.move-topic', {
    from: { topic: 'Pets', subject: 'owner' },
    to: { topic: 'Animals of the house', subject: 'owner' },
  });

  const traces = await forgetAndReadTraces(ctx, {
    words: 'marmalade',
    forget: () =>
      ctx.owner.act('memory.forget', {
        items: [{ itemID: written.itemID, version: 1, state: 'active' }],
      }),
  });

  expect(traces.after).toContain('log: kernel.action-settled');
  expect(traces.after.filter((place) => !place.startsWith('log: kernel.'))).toStrictEqual([]);
});

test('it keeps the sub-topic in earlier results for a forgotten item in an index that folded its topic', async () => {
  const ctx = await setupTest({ index: { tokens: 3000, openTopicItems: 1, topicPage: 200 } });

  const remember = (text: string, topic: string) =>
    readDoneValue(
      ctx.assistant.act('memory.remember', { ...ctx.labels, text, subject: 'owner', topic }),
    );

  const first = await remember('Sees the vet in June', 'Pets/Marmalade');
  const second = await remember('Sleeps on the stove', 'Pets/Marmalade');

  await remember('Eats twice a day', 'Pets/Fish');
  await remember('Hides in the reeds', 'Pets/Fish');
  await remember('Likes warm water', 'Pets/Fish');

  await ctx.assistant.act('memory.context', {
    threadID: 'thread-1',
    opens: true,
    text: 'hello',
    given: [],
  });

  const traces = await forgetAndReadTraces(ctx, {
    words: 'Marmalade',
    forget: () =>
      ctx.owner.act('memory.forget', {
        items: [first, second].map((item) => ({
          itemID: item.itemID,
          version: 1,
          state: 'active' as const,
        })),
      }),
  });

  expect(traces.after).toContain('log: kernel.action-settled');
  expect(traces.after.filter((place) => !place.startsWith('log: kernel.'))).toStrictEqual([]);
});

test('it refuses a replacement with the same count and clock before forgetting anything', async () => {
  const ctx = await setupTest();

  const first = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Pears ripen in spring',
      subject: 'owner',
    }),
  );

  const expectedInventory = await ctx.readInventory();

  await ctx.owner.act('memory.forget', {
    items: [{ itemID: first.itemID, version: 1, state: 'active' }],
  });

  await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Plums ripen in summer',
    subject: 'owner',
  });

  const result = await ctx.owner.act('memory.forget', {
    all: true,
    startedAtMs: null,
    expectedInventory,
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'stale-items' } });

  const listed = await readDoneValue(ctx.owner.act('memory.list', { state: 'active' }));

  expect(listed).toMatchObject({ total: 1 });
});

test('it checks the remaining inventory even for additions on the same clock tick', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes tea', subject: 'owner' });
  await ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes coffee', subject: 'owner' });

  const expectedInventory = await ctx.readInventory();

  const first = await readDoneValue(
    ctx.owner.act('memory.forget', { all: true, startedAtMs: null, expectedInventory }),
  );

  invariant(first.left?.inventory !== undefined, 'one item remains');

  const remaining = await ctx.readInventory();

  expect(first.left.inventory).toStrictEqual(remaining);

  await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Likes lemonade',
    subject: 'owner',
  });

  const result = await ctx.owner.act('memory.forget', {
    all: true,
    startedAtMs: first.left.startedAtMs,
    expectedInventory: first.left.inventory,
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'stale-items' } });

  const listed = await readDoneValue(ctx.owner.act('memory.list', { state: 'active' }));

  expect(listed).toMatchObject({ total: 2 });
});

test('it takes the reviewed active and retired items across successive checked writes', async () => {
  const ctx = await setupTest();

  const first = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Carries a compass',
      subject: 'owner',
    }),
  );

  await ctx.owner.act('memory.retire', { itemID: first.itemID, version: 1 });

  ctx.clock.advance(1);

  const second = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Carries a map', subject: 'owner' }),
  );

  const expectedInventory = await ctx.readInventory();

  const retired = await readDoneValue(
    ctx.owner.act('memory.forget', { all: true, startedAtMs: null, expectedInventory }),
  );

  invariant(retired.left?.inventory !== undefined, 'the response includes the remaining inventory');

  const active = await readDoneValue(
    ctx.owner.act('memory.forget', {
      all: true,
      startedAtMs: retired.left.startedAtMs,
      expectedInventory: retired.left.inventory,
    }),
  );

  expect([retired.itemIDs, active.itemIDs, active.left?.items]).toStrictEqual([
    [first.itemID],
    [second.itemID],
    0,
  ]);
});

test('it counts only items the caller can forget even when another agent shares an item', async () => {
  const ctx = await setupTest();

  const mine = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      text: 'Keeps rosemary',
      subject: 'owner',
    }),
  );

  const shared = await readDoneValue(
    ctx.juniper.act('memory.remember', {
      ...ctx.labels,
      text: 'Keeps lavender',
      subject: 'owner',
      isSystem: true,
    }),
  );

  const past = await readDoneValue(
    ctx.juniper.act('memory.remember', {
      ...ctx.labels,
      text: 'Keeps basil',
      subject: 'owner',
      isSystem: true,
    }),
  );

  await ctx.juniper.act('memory.retire', { itemID: past.itemID, version: 1 });

  const normal = await readDoneValue(ctx.assistant.act('memory.list', { state: 'active' }));

  const owner = await readDoneValue(
    ctx.owner.act('memory.list', { state: 'active', includeInventory: true }),
  );

  const active = await readDoneValue(
    ctx.assistant.act('memory.list', { state: 'active', includeInventory: true }),
  );

  const retired = await readDoneValue(
    ctx.assistant.act('memory.list', { state: 'retired', includeInventory: true }),
  );

  invariant(
    active.inventory !== undefined && retired.inventory !== undefined,
    'both lists include their inventories',
  );

  const forgotten = await ctx.assistant.act('memory.forget', {
    all: true,
    startedAtMs: null,
    expectedInventory: { active: active.inventory, retired: retired.inventory },
  });

  const remaining = await readDoneValue(ctx.owner.act('memory.list', { state: 'active' }));

  expect({
    normal: normal.total,
    owner: owner.total,
    active: active.total,
    retired: retired.total,
    forgotten,
    remaining,
  }).toMatchObject({
    normal: 2,
    owner: 2,
    active: 1,
    retired: 0,
    forgotten: { kind: 'done', value: { itemIDs: [mine.itemID] } },
    remaining: { total: 1, items: [{ item: { itemID: shared.itemID } }] },
  });
});
