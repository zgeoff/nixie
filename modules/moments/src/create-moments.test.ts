import { expect, test } from 'bun:test';
import { startMomentHost } from './test-utils/start-moment-host.ts';

test('it counts the last 7 days, the retired moments too, and leaves out the older ones', async () => {
  const ctx = await startMomentHost();
  const own = await ctx.post('How is the bean bed?');
  const other = await ctx.post('Draw the plan.', 'plan');

  await ctx.keep(own, own);

  ctx.clock.advance(7 * 24 * 60 * 60 * 1000);

  const kept = await ctx.keep(own, own);

  await ctx.keep(other, other, { threadID: 'plan' });
  await ctx.actAs('home', 'moments.retire', { momentID: kept.momentID, version: 1 });

  const line = await ctx.readWeekLine();

  expect(line).toBe(
    'Moments kept this week: 2 (1 by you, 1 by another of your tasks). 2 are waiting for a reflection.',
  );
});

test('it holds the same moments after a rebuild from the log', async () => {
  const ctx = await startMomentHost();
  const pond = await ctx.look('the pond');
  const bed = await ctx.look('the bean bed');
  const kept = await ctx.keep(pond, bed);
  const plant = await ctx.plant();

  const target = { momentID: kept.momentID };

  await ctx.you('moments.edit', { ...target, version: 1, first: bed, last: bed });
  await ctx.you('moments.link', { ...target, itemID: plant });
  await ctx.actAs('home', 'moments.reflect', { ...target, version: 2, text: 'It was dry.' });

  const before = [await ctx.read(kept.momentID), await ctx.readList({})];

  await ctx.rebuild();

  const after = [await ctx.read(kept.momentID), await ctx.readList({})];

  expect(after).toStrictEqual(before);
});
