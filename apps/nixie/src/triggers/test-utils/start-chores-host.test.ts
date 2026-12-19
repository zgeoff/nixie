import { expect, test } from 'bun:test';
import {
  DAILY,
  DAY_MS,
  FROST_NORTH,
  HOUR_MS,
  START_MS,
  buildFrost,
  startChoresHost,
} from './start-chores-host.ts';

test('it starts a clean one-off for each letter, side by side, and leaves out one that does not fit', async () => {
  const ctx = await startChoresHost();

  ctx.chore.onStep = () => Promise.resolve('goes-on');

  await ctx.create({
    name: 'Sort letters',
    brief: 'File it.',
    when: { on: 'letters.arrived', match: { sender: 'robin' } },
  });

  ctx.letters.push(
    { sender: 'robin', subject: 'beans' },
    { sender: 'wren', subject: 'peas' },
    { sender: 'robin', subject: 'kale' },
  );

  await ctx.pass(HOUR_MS);

  const [chore] = await ctx.list();

  expect(chore).toMatchObject({ runs: 2, running: 2, when: { shown: 'each letter from robin' } });
  expect(new Set(ctx.heard.map((one) => one.threadID)).size).toBe(2);

  expect(ctx.heard.map((one) => one.words)).toStrictEqual([
    ['File it.', 'letters.arrived {"sender":"robin","subject":"beans"}'],
    ['File it.', 'letters.arrived {"sender":"robin","subject":"kale"}'],
  ]);
});

test('it wakes an ongoing one on its one thread each time', async () => {
  const ctx = await startChoresHost();

  await ctx.create({ name: 'Garden', brief: 'Plan it.', ongoing: true, when: DAILY });
  await ctx.pass(9.5 * HOUR_MS);
  await ctx.pass(DAY_MS);

  const [chore] = await ctx.list();

  expect(chore).toMatchObject({ runs: 2, running: 0 });
  expect(new Set(ctx.heard.map((one) => one.threadID)).size).toBe(1);

  expect(ctx.heard.map((one) => one.words)).toStrictEqual([
    ['Plan it.', `time.came {"atMs":${String(START_MS + 9 * HOUR_MS)},"missed":0}`],
    [`time.came {"atMs":${String(START_MS + 33 * HOUR_MS)},"missed":0}`],
  ]);
});

test('it skips a time while the last run works', async () => {
  const ctx = await startChoresHost();

  ctx.chore.onStep = () => Promise.resolve('goes-on');

  await ctx.create({ name: 'Water', brief: 'Water.', when: DAILY });
  await ctx.pass(9.5 * HOUR_MS);
  await ctx.pass(DAY_MS);

  const busy = await ctx.list();

  expect(busy[0]).toMatchObject({ runs: 1, running: 1 });
  expect(ctx.heard).toHaveLength(1);
});

test('it skips, postpones, changes and takes down a time through the feature that owns time', async () => {
  const ctx = await startChoresHost();
  const choreID = await ctx.create({ name: 'Water', brief: 'Water.', when: DAILY });

  const readWhen = async () => {
    const [chore] = await ctx.list();

    return chore?.when ?? null;
  };

  const set = await readWhen();

  const waitID = set?.waitID ?? '';

  const skipped = await ctx.act('time.skip', { waitID });
  const afterSkip = await readWhen();

  const postponed = await ctx.act('time.postpone', {
    waitID,
    untilMs: START_MS + DAY_MS + 12 * HOUR_MS,
  });

  const afterPostpone = await readWhen();

  await ctx.act('chores.change', {
    choreID,
    when: {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'daily', at: ['18:00'] } } },
    },
  });

  const afterChange = await readWhen();

  await ctx.act('chores.change', { choreID, when: { on: 'letters.arrived', match: {} } });

  const afterSwitch = await readWhen();

  // The old wait's timer is gone, and not only unheard.
  const oldTime = await ctx.act('time.skip', { waitID });

  await ctx.pass(DAY_MS);

  expect({ skipped, postponed, oldTime }).toMatchObject({
    oldTime: { value: { result: 'not-pending' } },
    skipped: { value: { result: 'skipped' } },
    postponed: { value: { result: 'postponed' } },
  });

  expect([set, afterSkip, afterPostpone, afterChange].map((when) => when?.shown)).toStrictEqual([
    'next at 2031-02-03T09:00:00.000Z',
    'next at 2031-02-04T09:00:00.000Z',
    'next at 2031-02-04T12:00:00.000Z',
    'next at 2031-02-03T18:00:00.000Z',
  ]);

  expect(afterChange?.waitID).toBe(waitID);
  expect(afterSwitch?.waitID).not.toBe(waitID);

  // The old time no longer rings.
  expect(ctx.heard).toStrictEqual([]);
});

test('it ends with a trigger that fires once, and stops hearing one the user ended', async () => {
  const ctx = await startChoresHost();

  await ctx.create({
    name: 'Book a table',
    brief: 'Book it.',
    when: { on: 'time.once', match: { atMs: START_MS + HOUR_MS } },
  });

  const letterChoreID = await ctx.create({
    name: 'Sort letters',
    brief: 'File it.',
    when: { on: 'letters.arrived', match: {} },
  });

  await ctx.act('chores.stop', { choreID: letterChoreID });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass(2 * HOUR_MS);

  const listed = await ctx.list();

  expect(listed.map((one) => [one.state, one.runs, one.when])).toStrictEqual([
    ['ended', 1, null],
    ['ended', 0, null],
  ]);
});

test('it hears an event of a server that comes, goes and comes back', async () => {
  const ctx = await startChoresHost();

  await ctx.listGarden(true);
  await ctx.create({ name: 'Cover beds', brief: 'Cover it.', when: FROST_NORTH });

  ctx.pages.push(buildFrost('e1'));

  await ctx.pass(HOUR_MS);
  await ctx.act('mcp.disconnect', { server: 'garden' });

  const gone = await ctx.list();

  const pollsBefore = ctx.polls.length;

  await ctx.pass(HOUR_MS);

  const pollsWhileGone = ctx.polls.length - pollsBefore;

  await ctx.listGarden(true);

  ctx.pages.push(buildFrost('e2'));

  await ctx.pass(HOUR_MS);

  const back = await ctx.list();

  expect({ gone: gone[0]?.when?.shown, pollsWhileGone, back: back[0] }).toMatchObject({
    gone: null,
    pollsWhileGone: 0,
    back: { runs: 2, when: { shown: 'Frost is coming to a bed.' } },
  });

  expect(ctx.polls.at(-1)).toMatchObject({
    name: 'frost',
    arguments: { bed: 'north' },
    cursor: 'e1',
  });
});

test('it keeps a wait whose feature is not installed, and goes on once it is back', async () => {
  const ctx = await startChoresHost();

  await ctx.create({
    name: 'Sort letters',
    brief: 'File it.',
    when: { on: 'letters.arrived', match: {} },
  });

  await ctx.restart({ withoutLetters: true });

  const gone = await ctx.list();

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.restart({ withoutLetters: false });
  await ctx.pass(HOUR_MS);

  const back = await ctx.list();

  expect([gone[0]?.when?.shown, back[0]?.when?.shown, back[0]?.runs]).toStrictEqual([
    null,
    'each letter from anyone',
    1,
  ]);
});

test('it starts a chore from a source that came after everything that waits', async () => {
  const ctx = await startChoresHost({ hasPond: true });

  await ctx.create({ name: 'Count frogs', brief: 'Count.', when: { on: 'pond.frogs' } });
  await ctx.host().host.writePorts((wired) => ctx.pond().come(wired));
  await ctx.pass();

  expect(ctx.heard.map((one) => one.words)).toStrictEqual([['Count.', 'three frogs']]);
});

test('it refuses a wrong name or match with what would do, and names nothing the caller may not have', async () => {
  const ctx = await startChoresHost();

  await ctx.listGarden(true);

  const draft = { name: 'x', brief: 'x' };

  const wrongName = await ctx.act('chores.create', { ...draft, when: { on: 'mail.came' } });

  const wrongMatch = await ctx.act('chores.create', {
    ...draft,
    when: { on: 'garden.frost', match: {} },
  });

  const wrongSchedule = await ctx.act('chores.create', {
    ...draft,
    when: { on: 'time.repeats', match: { schedule: { repeat: { frequency: 'now and then' } } } },
  });

  // The conversation may not wait for letters here.
  const notAllowed = await ctx
    .asThread('home', 'home')
    .actUnchecked('chores.create', { ...draft, when: { on: 'letters.arrived' } });

  expect({ wrongName, wrongMatch, wrongSchedule, notAllowed }).toMatchObject({
    wrongName: {
      kind: 'invalid',
      issues: [
        {
          path: ['when', 'on'],
          message:
            'mail.came is nothing you can wait for. Wait for one of time.repeats, time.once, letters.arrived, garden.frost',
        },
      ],
    },
    wrongMatch: {
      kind: 'invalid',
      issues: [{ path: ['when', 'match'], message: expect.stringContaining('"required":["bed"]') }],
    },
    wrongSchedule: {
      kind: 'invalid',
      issues: [{ path: ['when', 'match'], message: expect.stringContaining('frequency') }],
    },
    notAllowed: {
      kind: 'invalid',
      issues: [
        {
          message:
            'letters.arrived is nothing you can wait for. Wait for one of time.repeats, time.once, garden.frost',
        },
      ],
    },
  });
});

test('it stops hearing a trigger once the caller loses the right to it', async () => {
  const ctx = await startChoresHost();

  await ctx.create({
    name: 'Sort letters',
    brief: 'File it.',
    when: { on: 'letters.arrived', match: {} },
  });

  ctx.allowed.you = () => false;

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass(HOUR_MS);

  const [chore] = await ctx.list();

  expect([chore?.runs, chore?.when?.shown]).toStrictEqual([0, null]);
});

test('it tells the conversation, holds what comes inside its window, and stops at its end', async () => {
  const ctx = await startChoresHost();

  await ctx.act('home.watch', {
    key: 'letters',
    when: { on: 'letters.arrived', match: {} },
    atMostEveryMs: 2 * HOUR_MS,
    untilMs: START_MS + 10 * HOUR_MS,
  });

  ctx.letters.push({ sender: 'robin', subject: 'beans' });

  await ctx.pass(HOUR_MS);

  ctx.letters.push({ sender: 'wren', subject: 'peas' });

  await ctx.pass(HOUR_MS);

  const held = ctx.home.length;

  await ctx.pass(HOUR_MS);

  const released = ctx.home.length;

  ctx.letters.push({ sender: 'kit', subject: 'kale' });

  await ctx.pass(10 * HOUR_MS);

  expect({ held, released, last: ctx.home.length }).toStrictEqual({
    held: 1,
    released: 2,
    last: 2,
  });
});
