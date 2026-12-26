import { expect, test } from 'bun:test';
import { startMomentHost } from '../test-utils/start-moment-host.ts';

test('it gives a moment a new title, and says that you wrote it when you did', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  await ctx.actAs('home', 'moments.edit', {
    momentID: kept.momentID,
    version: 1,
    title: 'The dry bed',
  });

  const byThread = await ctx.read(kept.momentID);

  await ctx.you('moments.edit', { momentID: kept.momentID, version: 2, title: 'My dry bed' });

  const byYou = await ctx.read(kept.momentID);

  expect([byThread, byYou]).toMatchObject([
    { title: 'The dry bed', isTitleYours: false, version: 2, editedAtMs: 0 },
    { title: 'My dry bed', isTitleYours: true, version: 3 },
  ]);
});

test('it copies the tool uses that wider ends bring in, once each, and shows none that they left out', async () => {
  const ctx = await startMomentHost();
  const pond = await ctx.look('the pond');
  const shed = await ctx.look('the shed');
  const bed = await ctx.look('the bean bed');
  const kept = await ctx.keep(pond, shed);

  const move = { momentID: kept.momentID };

  await ctx.you('moments.edit', { ...move, version: 1, first: shed, last: bed });

  const moved = await ctx.read(kept.momentID);

  await ctx.you('moments.edit', { ...move, version: 2, first: pond, last: bed });

  const widened = await ctx.read(kept.momentID);

  expect([moved, widened]).toMatchObject([
    { recordCount: 2, entries: [{ actionID: shed.id }, { actionID: bed.id }] },
    {
      recordCount: 3,
      entries: [{ actionID: pond.id }, { actionID: shed.id }, { actionID: bed.id }],
    },
  ]);

  expect(widened.entries).toHaveLength(3);
});

test('it refuses a thread that moves the ends of a moment from another thread', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);
  const other = await ctx.post('Draw the plan.', 'plan');

  const moved = await ctx.actAs('plan', 'moments.edit', {
    momentID: kept.momentID,
    version: 1,
    first: other,
    last: other,
  });

  expect(moved).toMatchObject({ kind: 'refused', refusal: { kind: 'not-on-your-thread' } });
});

test('it refuses an edit made from an older version, and says which one the moment is at', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  await ctx.you('moments.edit', { momentID: kept.momentID, version: 1, title: 'The dry bed' });

  const stale = await ctx.you('moments.edit', {
    momentID: kept.momentID,
    version: 1,
    title: 'The wet bed',
  });

  expect(stale).toMatchObject({ kind: 'refused', refusal: { kind: 'stale', version: 2 } });
});

test('it refuses an edit that says what the moment says already', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message, { title: 'The dry bed' });

  const target = { momentID: kept.momentID, version: 1 };

  const title = await ctx.you('moments.edit', { ...target, title: 'The dry bed' });
  const ends = await ctx.you('moments.edit', { ...target, first: message, last: message });

  expect([title, ends]).toMatchObject([
    { kind: 'refused', refusal: { kind: 'unchanged' } },
    { kind: 'refused', refusal: { kind: 'unchanged' } },
  ]);
});

test('it takes a title alone or both ends together, and nothing else', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  const target = { momentID: kept.momentID, version: 1 };

  const results = [
    await ctx.you('moments.edit', target),
    await ctx.you('moments.edit', { ...target, first: message }),
    await ctx.you('moments.edit', { ...target, title: 'A', first: message, last: message }),
  ];

  expect(results.map((result) => result.kind)).toStrictEqual(['invalid', 'invalid', 'invalid']);
});
