import { expect, test } from 'bun:test';
import { findAskingThread } from '@heynixie/threads';
import { startMomentHost } from '../test-utils/start-moment-host.ts';
import type { MomentReader } from '../types.ts';

// The plan thread has an audience of its own: itself and the user. Every other thread is shared.
async function setupTest() {
  const ctx = await startMomentHost({
    canReadMoments: (_wired, reader, threadID) =>
      Promise.resolve(
        threadID !== 'plan' ||
          reader.actorID === 'user' ||
          findAskingThread(reader.cause) === 'plan',
      ),
  });

  const secret = await ctx.say('The heron code is 5521.', 'plan');
  const kept = await ctx.keep(secret, secret, { threadID: 'plan', title: 'Heron report' });

  return { ...ctx, hidden: { momentID: kept.momentID }, secret };
}

test('it answers a thread outside the audience as it answers for a moment that does not exist', async () => {
  const ctx = await setupTest();
  const read = await ctx.actAs('home', 'moments.read', { ...ctx.hidden, include: 'all' });

  const missing = await ctx.actAs('home', 'moments.read', {
    momentID: '00000000-0000-4000-8000-ffffffffffff',
    include: 'all',
  });

  expect(read).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
  expect(missing).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it opens the moment for the thread itself and for the user', async () => {
  const ctx = await setupTest();
  const own = await ctx.read(ctx.hidden.momentID, { reader: 'plan' });
  const yours = await ctx.read(ctx.hidden.momentID, { reader: 'you' });

  expect([own.entries, yours.entries]).toMatchObject([
    [{ text: 'The heron code is 5521.' }],
    [{ text: 'The heron code is 5521.' }],
  ]);
});

test('it keeps a shared thread open to a thread that did not keep the moment', async () => {
  const ctx = await setupTest();
  const said = await ctx.post('The gate sticks in frost.');
  const kept = await ctx.keep(said, said);
  const page = await ctx.read(kept.momentID, { reader: 'plan' });

  expect(page.entries).toMatchObject([{ text: 'The gate sticks in frost.' }]);
});

test('it asks about a named call too, with its actor and cause', async () => {
  const asked: { reader: MomentReader; threadID: string }[] = [];

  const ctx = await startMomentHost({
    canReadMoments: (_wired, reader, threadID) => {
      asked.push({ reader, threadID });

      return Promise.resolve(false);
    },
  });

  const said = await ctx.say('The heron code is 5521.', 'plan');
  const kept = await ctx.keep(said, said, { threadID: 'plan' });

  asked.length = 0;

  const named = await ctx.you('moments.read', { momentID: kept.momentID });

  expect(named).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
  expect(asked).toMatchObject([{ reader: { actorID: 'user' }, threadID: 'plan' }]);
});

test('it tells nothing of the version of a hidden moment', async () => {
  const ctx = await setupTest();
  const stale = await ctx.actAs('home', 'moments.retire', { ...ctx.hidden, version: 7 });

  expect(stale).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it leaves a hidden moment out of each list and search, and keeps each page full', async () => {
  const ctx = await setupTest();
  const first = await ctx.post('Water the ferns.');
  const older = await ctx.keep(first, first, { title: 'Heron feeder' });
  const second = await ctx.post('Cover the beans.');
  const newer = await ctx.keep(second, second, { title: 'Heron net' });
  const third = await ctx.say('The heron left at noon.', 'plan');

  await ctx.keep(third, third, { threadID: 'plan', title: 'Heron sighting' });

  const listed = await ctx.actAs('home', 'moments.find', { limit: 2 });
  const searched = await ctx.actAs('home', 'moments.find', { query: 'heron' });
  const narrowed = await ctx.actAs('home', 'moments.find', { threadID: 'plan' });
  const yours = await ctx.readList({});

  expect(listed).toMatchObject({
    value: {
      moments: [{ momentID: newer.momentID }, { momentID: older.momentID }],
      next: null,
    },
  });

  expect(searched).toMatchObject({
    value: {
      moments: expect.toIncludeSameMembers([
        expect.objectContaining({ title: 'Heron net' }),
        expect.objectContaining({ title: 'Heron feeder' }),
      ]),
    },
  });

  expect(narrowed).toMatchObject({ value: { moments: [], next: null } });
  expect(yours.moments).toHaveLength(4);
});

test('it keeps the title of a hidden moment off the items that it links to', async () => {
  const ctx = await setupTest();
  const plant = await ctx.plant();

  await ctx.actAs('plan', 'moments.link', { ...ctx.hidden, itemID: plant });

  const linked = await ctx.readLinksTo([plant]);

  expect(linked).toStrictEqual(new Map());
});

test.each([
  ['moments.edit', { title: 'Mine now' }],
  ['moments.reflect', { text: 'A guess.' }],
  ['moments.retire', {}],
])('it refuses %s from outside the audience, and records no title', async (operation, more) => {
  const ctx = await setupTest();
  const changed = await ctx.actAs('home', operation, { ...ctx.hidden, version: 1, ...more });
  const titled = await ctx.you('kernel.activity', { query: 'Heron report' });
  const page = await ctx.read(ctx.hidden.momentID, { reader: 'you' });

  expect(changed).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
  expect(titled).toMatchObject({ value: { records: [{ operation: 'moments.keep' }] } });
  expect(page).toMatchObject({ title: 'Heron report', version: 1, state: 'active' });
});

test('it refuses a link from outside the audience', async () => {
  const ctx = await setupTest();
  const plant = await ctx.plant();
  const link = await ctx.actAs('home', 'moments.link', { ...ctx.hidden, itemID: plant });

  expect(link).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it keeps the title of a hidden keep from the conversation', async () => {
  const ctx = await setupTest();
  const told = await ctx.readTold();

  expect(told).toStrictEqual([]);
});

test('it tells the conversation of a keep that the conversation may reach', async () => {
  const ctx = await startMomentHost({ canReadMoments: () => Promise.resolve(true) });
  const said = await ctx.say('The plan is drawn.', 'plan');

  await ctx.keep(said, said, { threadID: 'plan', title: 'Heron report' });

  const told = await ctx.readTold();

  expect(told).toStrictEqual([expect.stringContaining('Heron report')]);
});
