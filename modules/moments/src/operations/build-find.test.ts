import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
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

test('it reports forgets of linked item types and messages to the exporter and tells no thread', async () => {
  const ctx = await startMomentHost();
  const plant = await ctx.plant();
  const message = await ctx.post('Harvest the peas.');
  const before = await ctx.readList({});

  await ctx.you('garden.pull', { plant });

  const linked = await ctx.readList({});

  await ctx.you('kernel.forget', { subject: message });

  const after = await ctx.readList({});
  const own = await ctx.actAs('home', 'moments.find', {});

  expect(linked.lastForgetSeq).toBeGreaterThan(before.lastForgetSeq ?? Infinity);
  expect(after.lastForgetSeq).toBeGreaterThan(linked.lastForgetSeq ?? Infinity);
  expect(own).toHaveProperty('value', { moments: [], next: null, isMeaningReady: true });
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

test('it finds a moment by the meaning of its title and of a reflection, until each one goes', async () => {
  // frost and icy mean one thing, frogs and pond another, and every other word means nothing
  const meanings = [/frost|icy/u, /frog|pond/u];

  const ctx = await startMomentHost({
    encoder: {
      id: 'meanings',
      open: () =>
        Promise.resolve({
          encode: (texts) =>
            Promise.resolve(
              texts.map((text) =>
                Float32Array.from({ length: 384 }, (_, index) =>
                  meanings[Math.floor(index / 16)]?.test(text) === true ? 1 : 0,
                ),
              ),
            ),
          close: () => Promise.resolve(),
        }),
    },
  });

  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message, { title: 'The first frost' });

  const momentID = kept.momentID;

  await ctx.actAs('home', 'moments.reflect', { momentID, version: 1, text: 'Mind the frogs.' });

  const readBoth = () =>
    waitFor(async () => {
      await ctx.host().runWorker('search.moments-encode-search');

      const title = await ctx.readList({ query: 'icy' });
      const reflection = await ctx.readList({ query: 'pond' });

      expect([title.isMeaningReady, reflection.isMeaningReady]).toStrictEqual([true, true]);

      return [title, reflection].map((found) => found.moments.map((moment) => moment.momentID));
    });

  const before = await readBoth();
  const page = await ctx.read(momentID);

  await ctx.you('moments.remove-reflection', {
    momentID,
    version: 2,
    reflectionID: page.reflections[0]?.reflectionID,
  });

  await ctx.you('moments.edit', { momentID, version: 3, title: 'The dry bed' });

  const after = await readBoth();

  expect({ before, after }).toStrictEqual({ before: [[momentID], [momentID]], after: [[], []] });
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

test.each([
  [' ＧＡＲＤ ', true],
  ['庭園', true],
  ['garden!', false],
  ['invis', false],
  ['ﷺ', false],
] as const)('it searches for the literal part %s', async (query, matches) => {
  const ctx = await startMomentHost();
  const message = await ctx.post('Invisible transcript');
  const kept = await ctx.keep(message, message, { title: 'Garden' });

  await ctx.you('moments.note', { momentID: kept.momentID, version: 1, text: '日本庭園です' });
  await ctx.keep(message, message, { title: 'صلى' });

  const found = await ctx.readList({ query });

  expect(found).toStrictEqual({
    moments: matches
      ? [
          {
            momentID: kept.momentID,
            title: 'Garden',
            version: 2,
            state: 'active',
            threadID: 'home',
            taskName: null,
            keptAtMs: 0,
            editedAtMs: 0,
            reflectionCount: 0,
          },
        ]
      : [],
    next: null,
    lastForgetSeq: 0,
    isMeaningReady: false,
  });
});

test('it ranks a match in both fields above a newer match in one after a rebuild', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('Which path?');
  const kept = await ctx.keep(message, message, { title: 'Garden' });

  await ctx.you('moments.note', { momentID: kept.momentID, version: 1, text: '日本庭園です' });
  await ctx.keep(message, message, { title: 'Garden path' });
  await ctx.rebuild();

  const found = await ctx.readList({ query: 'gard  庭園', limit: 1 });

  expect(found).toStrictEqual({
    moments: [
      {
        momentID: kept.momentID,
        title: 'Garden',
        version: 2,
        state: 'active',
        threadID: 'home',
        taskName: null,
        keptAtMs: 0,
        editedAtMs: 0,
        reflectionCount: 0,
      },
    ],
    next: null,
    lastForgetSeq: 0,
    isMeaningReady: false,
  });
});

test('it fills the page past a match damaged after indexing', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('Which path?');
  const kept = await ctx.keep(message, message, { title: 'Garden' });

  await ctx.you('moments.note', { momentID: kept.momentID, version: 1, text: 'The gate' });

  const broken = await ctx.keep(message, message, { title: 'Garden path' });

  await ctx.damage(broken.momentID);

  const found = await ctx.readList({ query: 'gard', limit: 1 });

  expect(found).toStrictEqual({
    moments: [
      {
        momentID: kept.momentID,
        title: 'Garden',
        version: 2,
        state: 'active',
        threadID: 'home',
        taskName: null,
        keptAtMs: 0,
        editedAtMs: 0,
        reflectionCount: 0,
      },
    ],
    next: null,
    lastForgetSeq: 0,
    isMeaningReady: false,
  });
});
