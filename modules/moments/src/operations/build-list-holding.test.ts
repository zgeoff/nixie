import { expect, test } from 'bun:test';
import { startMomentHost } from '../test-utils/start-moment-host.ts';

test('it lists the moments whose stretch has a message or a tool use, the retired ones too', async () => {
  const ctx = await startMomentHost();
  const first = await ctx.post('How is the bean bed?');
  const look = await ctx.look('the bean bed');
  const last = await ctx.say('It is dry.');
  const whole = await ctx.keep(first, last);
  const short = await ctx.keep(first, first);

  await ctx.actAs('home', 'moments.retire', { momentID: whole.momentID, version: 1 });

  const results = [
    await ctx.you('moments.list-holding', { subject: first }),
    await ctx.you('moments.list-holding', { subject: look }),
    await ctx.you('moments.list-holding', { subject: { type: 'threads.message', id: 'none' } }),
  ];

  expect(results).toMatchObject([
    { value: { momentIDs: [whole.momentID, short.momentID] } },
    { value: { momentIDs: [whole.momentID] } },
    { value: { momentIDs: [] } },
  ]);
});

test('it leaves out a moment whose ends moved past the tool use it copied', async () => {
  const ctx = await startMomentHost();
  const look = await ctx.look('the bean bed');
  const last = await ctx.say('It is dry.');
  const kept = await ctx.keep(look, last);

  await ctx.you('moments.edit', { momentID: kept.momentID, version: 1, first: last, last });

  const holding = await ctx.you('moments.list-holding', { subject: look });

  expect(holding).toMatchObject({ value: { momentIDs: [] } });
});
