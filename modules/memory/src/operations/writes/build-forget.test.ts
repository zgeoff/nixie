import { expect, test } from 'bun:test';
import { readDone, readDoneValue } from '../../test-utils/read-done.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

function setupTest() {
  return startMemoryHost({ startMs: 1_000_000 });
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
    item: written.itemID,
    version: 1,
    text: 'Hides the spare key under the stone heron',
  });

  const forgotten = await ctx.owner.act('memory.forget', { item: written.itemID, version: 2 });
  const named = await ctx.owner.act('memory.recall', { items: [written.itemID] });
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

  await ctx.owner.act('memory.forget', { item: written.itemID, version: 1 });

  const restarted = await ctx.restart();
  const named = await restarted.owner.act('memory.recall', { items: [written.itemID] });

  expect(readDone(named).missing).toStrictEqual([written.itemID]);
});

test('it keeps an item whose cited source was forgotten, and shows the source as forgotten', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      text: 'Cycles to work',
      subject: 'owner',
      from: [letter],
    }),
  );

  await ctx.forgetLetter(letter);

  const named = await ctx.owner.act('memory.recall', { items: [written.itemID] });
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
    from: [first, second],
  });

  expect(written).toMatchObject({
    kind: 'refused',
    refusal: {
      code: 'UNKNOWN_SOURCE',
      message:
        'from names 2 records that are unknown or forgotten. Set from only to IDs the conversation or a tool result shows.',
    },
  });
});

test('it refuses to forget from a version that is no longer current', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Likes rain', subject: 'owner' }),
  );

  await ctx.owner.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Likes heavy rain',
  });

  const forgotten = await ctx.owner.act('memory.forget', { item: written.itemID, version: 1 });

  expect(forgotten).toMatchObject({ kind: 'refused', refusal: { code: 'STALE_VERSION' } });
});
