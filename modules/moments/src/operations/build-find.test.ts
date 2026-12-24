import { expect, test } from 'bun:test';
import { startMomentHost } from '../test-utils/start-moment-host.ts';

test('it lists the newest first, a page at a time', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');

  await ctx.keep(message, message, { title: 'One' });
  await ctx.keep(message, message, { title: 'Two' });
  await ctx.keep(message, message, { title: 'Three' });

  const first = await ctx.readList({ limit: 2 });
  const second = await ctx.readList({ limit: 2, after: first.next });

  expect([first, second]).toMatchObject([
    { moments: [{ title: 'Three' }, { title: 'Two' }], isMeaningReady: true },
    { moments: [{ title: 'One' }], next: null },
  ]);
});

test('it searches titles, notes and reflections by words, and says that meaning is not ready', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const bed = await ctx.keep(message, message, { title: 'The dry bed' });
  const pond = await ctx.keep(message, message, { title: 'The pond' });

  await ctx.you('moments.note', { momentID: pond.momentID, version: 1, text: 'Frogs moved in.' });

  const results = [
    await ctx.readList({ query: 'dry' }),
    await ctx.readList({ query: 'frogs' }),
    await ctx.readList({ query: 'heron' }),
  ];

  expect(results).toMatchObject([
    { moments: [{ momentID: bed.momentID }], isMeaningReady: false, next: null },
    { moments: [{ momentID: pond.momentID }] },
    { moments: [] },
  ]);
});

test('it finds the moments of one thread, between two times, with the task that kept each', async () => {
  const ctx = await startMomentHost();
  const own = await ctx.post('How is the bean bed?');
  const other = await ctx.post('Draw the plan.', 'plan');

  await ctx.keep(own, own, { title: 'Early' });

  ctx.clock.advance(1000);

  await ctx.keep(own, own, { title: 'Late' });
  await ctx.keep(other, other, { title: 'Plan', threadID: 'plan' });

  const results = [
    await ctx.readList({ threadID: 'plan' }),
    await ctx.readList({ from: 1000, threadID: 'home' }),
    await ctx.readList({ to: 1000 }),
  ];

  expect(results).toMatchObject([
    { moments: [{ title: 'Plan', taskName: 'Garden plan', threadID: 'plan' }] },
    { moments: [{ title: 'Late', taskName: null, keptAtMs: 1000 }] },
    { moments: [{ title: 'Early' }] },
  ]);
});

test('it lists a moment whose words no longer open, with no title', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  await ctx.damage(kept.momentID);

  const found = await ctx.readList({});

  expect(found.moments).toMatchObject([{ momentID: kept.momentID, title: null }]);
});
