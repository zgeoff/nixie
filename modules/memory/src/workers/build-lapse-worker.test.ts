import { expect, test } from 'bun:test';
import { readDoneValue } from '../test-utils/read-done.ts';
import { readRecalled } from '../test-utils/read-recalled.ts';
import { startMemoryHost } from '../test-utils/start-memory-host.ts';

function setupTest() {
  return startMemoryHost({ startMs: 1_000_000 });
}

test('it leaves an item out of search once its end time passes, before the lapse worker does its work', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'The plumber comes on Friday',
    subject: 'owner',
    until: 1_030_000,
  });

  ctx.clock.advance(30_000);

  const searched = await ctx.assistant.act('memory.recall', { query: 'plumber' });

  expect(readRecalled(searched).items).toStrictEqual([]);
});

test('it retires an item once its end time passes, and a restore then drops the end time', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'The plumber comes on Friday',
      subject: 'owner',
      until: 1_030_000,
    }),
  );

  ctx.clock.advance(30_000);

  await ctx.runWorker('memory.lapse');

  const named = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });
  const restored = await ctx.owner.act('memory.restore', { itemID: written.itemID, version: 1 });
  const after = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  expect(readRecalled(named).items.map((item) => item.state)).toStrictEqual(['retired']);
  expect(restored).toMatchObject({ kind: 'done', value: { version: 2, wordsVersion: 2 } });
  expect(readRecalled(after).items).toMatchObject([{ state: 'active', untilMs: null }]);
});

test('it leaves an item whose end time has not passed', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'The plumber comes on Friday',
      subject: 'owner',
      until: 1_030_000,
    }),
  );

  ctx.clock.advance(29_999);

  await ctx.runWorker('memory.lapse');

  const named = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  expect(readRecalled(named).items.map((item) => item.state)).toStrictEqual(['active']);
});
