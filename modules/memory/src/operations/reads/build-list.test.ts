import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { DAY_MS } from '../../constants.ts';
import { toItemID } from '../../items/to-item-id.ts';
import { readDoneValue } from '../../test-utils/read-done.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

async function setupTest() {
  const ctx = await startMemoryHost({ startMs: 100 * DAY_MS });

  return {
    ...ctx,
    remember: (
      text: string,
      extra: { readonly until?: number; readonly isPinned?: boolean } = {},
    ) =>
      readDoneValue(
        ctx.owner.act('memory.remember', { ...ctx.labels, text, subject: 'owner', ...extra }),
      ),
    readTexts: async (state: 'active' | 'pinned' | 'retired' | 'new' | 'ending') => {
      const listed = await readDoneValue(ctx.owner.act('memory.list', { state }));

      return listed.items.map((entry) => (entry.kind === 'item' ? entry.item.text : entry.kind));
    },
  };
}

test('it lists the items in each state', async () => {
  const ctx = await setupTest();

  await ctx.remember('Ends in a month', { until: ctx.clock.now() + 38 * DAY_MS });

  ctx.clock.advance(8 * DAY_MS);

  await ctx.remember('Ends next week', { until: ctx.clock.now() + 7 * DAY_MS });
  await ctx.remember('Is pinned', { isPinned: true });

  const gone = await ctx.remember('Is retired');

  await ctx.owner.act('memory.retire', { itemID: gone.itemID, version: 1 });

  const lists = {
    active: await ctx.readTexts('active'),
    pinned: await ctx.readTexts('pinned'),
    retired: await ctx.readTexts('retired'),
    new: await ctx.readTexts('new'),
    ending: await ctx.readTexts('ending'),
  };

  expect(lists).toStrictEqual({
    active: ['Is pinned', 'Ends next week', 'Ends in a month'],
    pinned: ['Is pinned'],
    retired: ['Is retired'],
    new: ['Is pinned', 'Ends next week'],
    ending: ['Ends next week', 'Ends in a month'],
  });
});

test('it lists a forgotten item as its short ID and its times, with no words', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('Is forgotten');

  await ctx.owner.act('memory.forget', {
    items: [{ itemID: written.itemID, version: 1, state: 'active' }],
  });

  const listed = await readDoneValue(ctx.owner.act('memory.list', { state: 'forgotten' }));

  expect(listed.items).toStrictEqual([
    {
      kind: 'forgotten',
      itemID: written.itemID,
      shortID: written.shortID,
      createdAtMs: 100 * DAY_MS,
      changedAtMs: 100 * DAY_MS,
    },
  ]);
});

test('it names an item whose words can not be read, so it can still be forgotten', async () => {
  const ctx = await setupTest();
  const written = await ctx.remember('Is damaged');

  await ctx.damage(written.itemID);

  const listed = await readDoneValue(ctx.owner.act('memory.list', { state: 'active' }));

  expect(listed.items).toStrictEqual([
    {
      kind: 'damaged',
      itemID: written.itemID,
      shortID: written.shortID,
      createdAtMs: 100 * DAY_MS,
      changedAtMs: 100 * DAY_MS,
      version: 1,
      state: 'active',
    },
  ]);
});

test('it goes on after the last item of a page, also when that item left the list', async () => {
  const ctx = await setupTest();

  const texts = Array.from({ length: 52 }, (_, place) => `Note ${place}`);
  const written = [];

  for (const text of texts) {
    const item = await ctx.remember(text);

    written.push(item);
  }

  const first = await readDoneValue(ctx.owner.act('memory.list', { state: 'active' }));

  await ctx.owner.act('memory.retire', { itemID: toItemID(written[2]?.itemID ?? ''), version: 1 });

  const second = await readDoneValue(
    ctx.owner.act('memory.list', { state: 'active', after: first.after ?? '' }),
  );

  expect({
    first: [first.items.length, first.total],
    second: second.items.map((entry) => (entry.kind === 'item' ? entry.item.text : entry.kind)),
    after: second.after,
  }).toStrictEqual({ first: [50, 52], second: ['Note 1', 'Note 0'], after: null });
});

test('it resumes among items with the same end time after the cursor item is retired', async () => {
  const ctx = await setupTest();

  const until = ctx.clock.now() + DAY_MS;
  const written = [];

  for (let index = 0; index < 52; index += 1) {
    const item = await ctx.remember(`Ending note ${index}`, { until });

    written.push(item);
  }

  const ordered = written.toSorted((left, right) => left.itemID.localeCompare(right.itemID));
  const cursorItem = ordered.at(49);

  invariant(cursorItem !== undefined);

  const first = await readDoneValue(ctx.owner.act('memory.list', { state: 'ending' }));

  invariant(first.after !== null);

  await readDoneValue(ctx.owner.act('memory.retire', { itemID: cursorItem.itemID, version: 1 }));

  const second = await readDoneValue(
    ctx.owner.act('memory.list', { state: 'ending', after: first.after }),
  );

  expect({ cursor: first.after, second }).toStrictEqual({
    cursor: `${until}.${cursorItem.itemID}`,
    second: {
      items: ordered.slice(50).map((item) => ({
        kind: 'item',
        item: expect.objectContaining({ itemID: item.itemID, untilMs: until }),
      })),
      total: 51,
      after: null,
      core: first.core,
    },
  });
});

test('it returns the sole later-ending item when the previous page leaves the list', async () => {
  const ctx = await setupTest();

  const earlierUntil = ctx.clock.now() + DAY_MS;
  const laterUntil = ctx.clock.now() + 2 * DAY_MS;
  const earlier = [];

  for (let index = 0; index < 50; index += 1) {
    const item = await ctx.remember(`Earlier note ${index}`, { until: earlierUntil });

    earlier.push({ itemID: item.itemID, version: 1, state: 'active' as const });
  }

  const later = await ctx.remember('Later note', { until: laterUntil });
  const first = await readDoneValue(ctx.owner.act('memory.list', { state: 'ending' }));

  invariant(first.after !== null);

  await readDoneValue(ctx.owner.act('memory.forget', { items: earlier }));

  const second = await readDoneValue(
    ctx.owner.act('memory.list', { state: 'ending', after: first.after }),
  );

  expect(second).toStrictEqual({
    items: [
      {
        kind: 'item',
        item: expect.objectContaining({ itemID: later.itemID, untilMs: laterUntil }),
      },
    ],
    total: 1,
    after: null,
    core: first.core,
  });
});
