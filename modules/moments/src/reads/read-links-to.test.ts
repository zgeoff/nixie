import { expect, test } from 'bun:test';
import { startMomentHost } from '../test-utils/start-moment-host.ts';

test('it gives the active moments linked to each item, the oldest first', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const first = await ctx.keep(message, message, { title: 'Water' });
  const second = await ctx.keep(message, message, { title: 'Shade' });
  const retired = await ctx.keep(message, message, { title: 'Frost' });
  const plant = await ctx.plant();
  const bare = await ctx.plant();

  for (const moment of [second, first, retired]) {
    await ctx.you('moments.link', { momentID: moment.momentID, itemID: plant });
  }

  await ctx.actAs('home', 'moments.retire', { momentID: retired.momentID, version: 1 });

  const links = await ctx.readLinksTo([plant, bare]);

  expect([...links.keys()]).toStrictEqual([plant.id]);

  expect(links.get(plant.id)).toMatchObject({
    moments: [
      { momentID: first.momentID, title: 'Water' },
      { momentID: second.momentID, title: 'Shade' },
    ],
    total: 2,
  });
});

test('it gives up to 25 moments of an item, and counts the rest', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const plant = await ctx.plant();

  for (let index = 1; index <= 26; index += 1) {
    const kept = await ctx.keep(message, message);

    await ctx.you('moments.link', { momentID: kept.momentID, itemID: plant });
  }

  const links = await ctx.readLinksTo([plant]);

  const linking = links.get(plant.id);

  expect([linking?.moments.length, linking?.total]).toStrictEqual([25, 26]);
});

test('it gives none to a caller that may not read moments', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);
  const plant = await ctx.plant();

  await ctx.you('moments.link', { momentID: kept.momentID, itemID: plant });

  const links = await ctx.readLinksTo([plant], ['memory.recall']);

  expect(links.size).toBe(0);
});
