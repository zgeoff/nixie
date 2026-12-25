import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { buildMeaningEncoder } from '../test-utils/build-meaning-encoder.ts';
import { readDoneValue } from '../test-utils/read-done.ts';
import { startMemoryHost } from '../test-utils/start-memory-host.ts';

async function setupTest() {
  const host = await startMemoryHost({
    encoder: buildMeaningEncoder({ train: 1, railway: 1 }).encoder,
  });

  return {
    ...host,
    remember: (text: string) =>
      readDoneValue(host.owner.act('memory.remember', { ...host.labels, text, subject: 'owner' })),
    encodeAll: () => host.runWorker('search.memory-encode-search'),
  };
}

test('it finds an item by its words, with its whole text', async () => {
  const ctx = await setupTest();
  const vent = await ctx.remember('The greenhouse vent opens at nine');

  await ctx.remember('Allergic to hazelnuts');

  const found = await ctx.readFoundItems('  vent ');

  expect(found).toStrictEqual([
    {
      subject: { type: 'memory.item', id: vent.itemID },
      words: 'The greenhouse vent opens at nine',
    },
  ]);
});

test('it finds an item by its meaning', async () => {
  const ctx = await setupTest();

  await ctx.remember('Takes the train to work');

  await waitFor(async () => {
    await ctx.encodeAll();

    const found = await ctx.readFoundItems('railway');

    expect(found.map((item) => item.words)).toStrictEqual(['Takes the train to work']);
  });
});

test('it leaves out retired and forgotten items', async () => {
  const ctx = await setupTest();
  const retired = await ctx.remember('The east vent sticks');
  const forgotten = await ctx.remember('The west vent sticks');

  await ctx.remember('The north vent sticks');
  await ctx.owner.act('memory.retire', { itemID: retired.itemID, version: 1 });

  await readDoneValue(
    ctx.owner.act('memory.forget', {
      items: [{ itemID: forgotten.itemID, version: 1, state: 'active' }],
    }),
  );

  const found = await ctx.readFoundItems('vent');

  expect(found.map((item) => item.words)).toStrictEqual(['The north vent sticks']);
});

test('it leaves out an item whose words no longer open', async () => {
  const ctx = await setupTest();
  const damaged = await ctx.remember('The east vent sticks');

  await ctx.remember('The north vent sticks');
  await ctx.damage(damaged.itemID);

  const found = await ctx.readFoundItems('vent');

  expect(found.map((item) => item.words)).toStrictEqual(['The north vent sticks']);
});

test('it gives at most 10 items, and never counts them as coming up', async () => {
  const ctx = await setupTest();

  for (let number = 1; number <= 11; number += 1) {
    await ctx.remember(`Vent ${String(number)} sticks`);
  }

  const found = await ctx.readFoundItems('vent');
  const log = await ctx.readOpenedLog();

  expect({
    count: found.length,
    surfaced: log.filter((event) => event.envelope.kind === 'memory.surfaced'),
  }).toStrictEqual({ count: 10, surfaced: [] });
});
