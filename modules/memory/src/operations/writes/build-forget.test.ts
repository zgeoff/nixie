import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import {
  seedAlteredClear,
  seedDamagedClear,
  seedDamagedPayload,
  seedStaleProjections,
} from '@heynixie/events/test-utils';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import { readDone, readDoneValue } from '../../test-utils/read-done.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

async function setupTest() {
  const memoryHost = await startMemoryHost({ startMs: 1_000_000 });

  return {
    ...memoryHost,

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

test('it forgets an item everywhere: by name, in search, in notices and in the store', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      text: 'Hides the spare key under the heron statue',
      subject: 'owner',
    }),
  );

  await ctx.assistant.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Hides the spare key under the stone heron',
  });

  const forgotten = await ctx.owner.act('memory.forget', { itemID: written.itemID, version: 2 });
  const named = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });
  const searched = await ctx.assistant.act('memory.recall', { query: 'heron' });
  const notices = await ctx.owner.act('memory.notices', {});

  expect(readDone(forgotten)).toStrictEqual({ kind: 'forgotten', itemID: written.itemID });

  expect({
    named: readDone(named),
    searched: readDone(searched).items,
    notices: readDone(notices).notices,
    stored: ctx.readStoreText().includes('heron'),
  }).toStrictEqual({
    named: { kind: 'recalled', items: [], missing: [written.itemID] },
    searched: [],
    notices: [],
    stored: false,
  });
});

test('it keeps an item forgotten after a restart', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Likes rain', subject: 'owner' }),
  );

  await ctx.owner.act('memory.forget', { itemID: written.itemID, version: 1 });

  const restarted = await ctx.restart();
  const named = await restarted.owner.act('memory.recall', { itemIDs: [written.itemID] });

  expect(readDone(named).missing).toStrictEqual([written.itemID]);
});

test('it keeps an item whose cited source was forgotten, and shows the source as forgotten', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      text: 'Cycles to work',
      subject: 'owner',
      sourceIDs: [letter],
    }),
  );

  await ctx.forgetLetter(letter);

  const named = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });
  const notices = await ctx.owner.act('memory.notices', {});

  expect({
    item: readDone(named).items.map((item) => [item.text, item.sources]),
    notice: readDone(notices).notices.map((notice) => notice.sources),
  }).toStrictEqual({
    item: [['Cycles to work', [{ source: letter, isForgotten: true }]]],
    notice: [[{ source: letter, isForgotten: true }]],
  });
});

test('it refuses to remember an item that cites forgotten sources, counting them and naming no ID', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeLetter();
  const second = await ctx.writeLetter();

  await ctx.forgetLetter(first);
  await ctx.forgetLetter(second);

  const written = await ctx.owner.act('memory.remember', {
    text: 'Cycles to work',
    subject: 'owner',
    sourceIDs: [first, second],
  });

  expect(written).toMatchObject({
    kind: 'refused',
    refusal: {
      code: 'UNKNOWN_SOURCE',
      message:
        'sourceIDs names 2 records that are unknown or forgotten. Set sourceIDs only to IDs the conversation or a tool result shows.',
    },
  });
});

test('it refuses to forget from a version that is no longer current', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Likes rain', subject: 'owner' }),
  );

  await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Likes heavy rain',
  });

  const forgotten = await ctx.owner.act('memory.forget', { itemID: written.itemID, version: 1 });

  expect(forgotten).toMatchObject({ kind: 'refused', refusal: { code: 'STALE_VERSION' } });
});

test.each([
  { damaged: 'words', seed: seedDamagedPayload, warning: {} },
  { damaged: 'clear fields', seed: seedDamagedClear, warning: { mayLeaveQuotes: true } },
  { damaged: 'facts', seed: seedAlteredClear, warning: {} },
])('it forgets every version of an item whose current one has damaged $damaged', async (row) => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Likes rain', subject: 'owner' }),
  );

  await ctx.owner.act('memory.edit', { itemID: written.itemID, version: 1, text: 'Likes snow' });

  const events = await ctx.readItemEvents(written.itemID);

  await row.seed(ctx.store, events.at(-1)?.event_id ?? '');

  const forgotten = await ctx.owner.act('memory.forget', { itemID: written.itemID, version: 2 });
  const left = await ctx.readItemEvents(written.itemID);

  expect({ forgotten: readDone(forgotten), left }).toStrictEqual({
    forgotten: { kind: 'forgotten', itemID: written.itemID, ...row.warning },
    left: events.map((event) => ({ event_id: event.event_id, erased: 1, payload: null })),
  });
});

test('it shows a forgotten item with damaged clear fields as missing, before and after a rebuild', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Likes rain', subject: 'owner' }),
  );

  const [event] = await ctx.readItemEvents(written.itemID);

  await seedDamagedClear(ctx.store, event?.event_id ?? 'missing');

  await ctx.owner.act('memory.forget', { itemID: written.itemID, version: 1 });

  const live = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  await seedStaleProjections(ctx.store);

  const restarted = await ctx.restart();
  const rebuilt = await restarted.owner.act('memory.recall', { itemIDs: [written.itemID] });

  expect([readDone(live), readDone(rebuilt)]).toStrictEqual([
    { kind: 'recalled', items: [], missing: [written.itemID] },
    { kind: 'recalled', items: [], missing: [written.itemID] },
  ]);
});
