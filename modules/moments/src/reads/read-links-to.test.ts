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

  expect(links.get(plant.id)).toMatchObject([
    { momentID: first.momentID, title: 'Water' },
    { momentID: second.momentID, title: 'Shade' },
  ]);
});
