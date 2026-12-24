import { expect, test } from 'bun:test';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/types.ts';

async function setupTest(options: GardenOptions = {}) {
  const garden = await startGarden(options);

  return {
    ...garden,

    // Delivers numbered messages, the first of them with the number given.
    sayMany: async (first: number, count: number, wake = true) => {
      for (let index = 0; index < count; index += 1) {
        await garden.say(`Row ${String(first + index)}.`, wake);
      }
    },

    // The numbers of the messages that each request brings and the one before it didn't, as the first,
    // the last and how many.
    readBrought: () => {
      const read = garden.requests.map((request) =>
        [...JSON.stringify(request.messages).matchAll(/Row (?<row>\d+)\./gu)].map((match) =>
          Number(match.groups?.['row']),
        ),
      );

      return read.map((rows, index) => {
        const before = new Set(read[index - 1]);

        const brought = rows.filter((row) => !before.has(row));

        return { first: brought.at(0), last: brought.at(-1), count: brought.length };
      });
    },
  };
}

test('it takes the oldest 64 messages in one request, and opens the next turn with those left', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'One.' }, { text: 'Two.' });

  await ctx.pause();
  await ctx.sayMany(1, 70);
  await ctx.resume();
  await ctx.settle();

  expect({ brought: ctx.readBrought(), log: await ctx.readLog() }).toStrictEqual({
    brought: [
      { first: 1, last: 64, count: 64 },
      { first: 65, last: 70, count: 6 },
    ],
    log: ['said: One.', 'turn finished', 'said: Two.', 'turn finished'],
  });
});

test('it takes the same 64 messages again after a crash, and then those left', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'One.' }, { text: 'One again.' }, { text: 'Two.' });

  ctx.hooks.replied = () => {
    delete ctx.hooks.replied;

    return ctx.crash();
  };

  await ctx.pause();
  await ctx.sayMany(1, 66);
  await ctx.resume();
  await ctx.settle();
  await ctx.waitForStart();

  ctx.clock.advance(60_000);

  await ctx.settle();

  expect(ctx.readBrought()).toStrictEqual([
    { first: 1, last: 64, count: 64 },
    { first: undefined, last: undefined, count: 0 },
    { first: 65, last: 66, count: 2 },
  ]);
});

test('it goes on to the message that woke the thread when 64 that wake nobody came before it', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'One.' }, { text: 'Two.' });

  await ctx.sayMany(1, 64, false);
  await ctx.sayMany(65, 1);
  await ctx.settle();

  expect(ctx.readBrought()).toStrictEqual([
    { first: 1, last: 64, count: 64 },
    { first: 65, last: 65, count: 1 },
  ]);
});

test('it brings an open turn 64 of the messages that came as a tool ran, and leaves the rest for the next turn', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { text: 'One.' },
    { text: 'Two.' },
  );

  ctx.hooks.digging = async () => {
    await ctx.sayMany(2, 67);
  };

  await ctx.sayMany(1, 1);
  await ctx.settle();

  expect({ brought: ctx.readBrought(), log: await ctx.readLog() }).toStrictEqual({
    brought: [
      { first: 1, last: 1, count: 1 },
      { first: 2, last: 65, count: 64 },
      { first: 66, last: 68, count: 3 },
    ],
    log: ['said: One.', 'turn finished', 'said: Two.', 'turn finished'],
  });
});

test('it ends a batch at work that a message type sets apart, so what is behind waits for the next turn', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { text: 'One.' },
    { text: 'Two.' },
  );

  await ctx.pause();
  await ctx.sayMany(1, 1);
  await ctx.assign('Dig the north bed.');
  await ctx.sayMany(2, 1);
  await ctx.resume();
  await ctx.settle();

  expect(ctx.readBrought()).toStrictEqual([
    { first: 1, last: 1, count: 1 },
    { first: undefined, last: undefined, count: 0 },
    { first: 2, last: 2, count: 1 },
  ]);
});

test('it waits out a busy model with work that ends its batch, and only then reads what is behind', async () => {
  const ctx = await setupTest();

  ctx.script(
    { fail: { error: 'overloaded', detail: 'the provider is busy' } },
    { text: 'One.' },
    { text: 'Two.' },
  );

  await ctx.pause();
  await ctx.assign('Dig the north bed.');
  await ctx.sayMany(1, 1);
  await ctx.resume();
  await ctx.settle();

  const waiting = ctx.requests.length;

  ctx.clock.advance(300_000);

  await ctx.settle();

  expect({ waiting, brought: ctx.readBrought(), log: await ctx.readLog() }).toStrictEqual({
    waiting: 1,
    brought: [
      { first: undefined, last: undefined, count: 0 },
      { first: undefined, last: undefined, count: 0 },
      { first: 1, last: 1, count: 1 },
    ],
    log: ['said: One.', 'turn finished', 'said: Two.', 'turn finished'],
  });
});

test('it goes on to the messages that wake nobody when they had no room beside the one that woke the thread', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'One.' }, { text: 'Two.' });

  await ctx.pause();
  await ctx.sayMany(1, 1);
  await ctx.sayMany(2, 64, false);
  await ctx.resume();
  await ctx.settle();

  expect(ctx.readBrought()).toStrictEqual([
    { first: 1, last: 64, count: 64 },
    { first: 65, last: 65, count: 1 },
  ]);
});

test('it fills the place of a message that was forgotten as the full turn waited', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'overloaded', detail: 'the provider is busy' } }, { text: 'One.' });

  await ctx.pause();

  const hi = await ctx.say('Hi.');

  await ctx.sayMany(1, 64);
  await ctx.resume();
  await ctx.settle();
  await ctx.forget(hi);

  ctx.clock.advance(300_000);

  await ctx.settle();

  expect(ctx.readBrought()).toStrictEqual([
    { first: 1, last: 63, count: 63 },
    { first: 64, last: 64, count: 1 },
  ]);
});

test('it tries a full turn again at once when the user writes, and once for each message', async () => {
  const ctx = await setupTest();

  const busy = { fail: { error: 'overloaded', detail: 'the provider is busy' } } as const;

  ctx.script(busy, busy, { text: 'One.' }, { text: 'Two.' });

  await ctx.pause();
  await ctx.sayMany(1, 64);
  await ctx.resume();
  await ctx.settle();

  const before = ctx.requests.length;

  await ctx.sayMany(65, 1);
  await ctx.settle();

  const asked = ctx.requests.length;

  ctx.clock.advance(600_000);

  await ctx.settle();

  expect({ before, asked, brought: ctx.readBrought() }).toStrictEqual({
    before: 1,
    asked: 2,
    brought: [
      { first: 1, last: 64, count: 64 },
      { first: undefined, last: undefined, count: 0 },
      { first: undefined, last: undefined, count: 0 },
      { first: 65, last: 65, count: 1 },
    ],
  });
});

test('it starts no turn in a pause for a mail that 64 messages kept out of the turn before', async () => {
  const ctx = await setupTest();

  const held = ctx.scriptHeld({ text: 'One.' });

  ctx.script({ text: 'Two.' });

  await ctx.sayMany(1, 64, false);
  await ctx.tell('The seeds shipped.');

  await held.entered;

  await ctx.pause();

  held.release();

  await ctx.settle();

  const paused = ctx.requests.length;

  await ctx.resume();
  await ctx.settle();

  expect({ paused, resumed: ctx.requests.length }).toStrictEqual({ paused: 1, resumed: 2 });
});

test('it opens the next turn with a message left behind that wakes nobody, though one before it is for later', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'One.' }, { text: 'Two.' });

  await ctx.pause();
  await ctx.sayMany(1, 1);
  await ctx.sayMany(2, 63, false);
  await ctx.say('Row 65.', { atMs: 9_000_000 });
  await ctx.sayMany(66, 1, false);
  await ctx.resume();
  await ctx.settle();

  expect(ctx.readBrought()).toStrictEqual([
    { first: 1, last: 64, count: 64 },
    { first: 65, last: 66, count: 2 },
  ]);
});

test.each([
  { title: 'a pause', hold: 'pause' },
  { title: 'the hold of a restored store', hold: 'writeRestored' },
] as const)(
  'it starts no turn in $title for what a full turn left, and one for it after the resume',
  async (row) => {
    const ctx = await setupTest();

    const held = ctx.scriptHeld({ text: 'One.' });

    ctx.script({ text: 'Two.' });

    await ctx.pause();
    await ctx.sayMany(1, 1);
    await ctx.sayMany(2, 64, false);
    await ctx.resume();

    await held.entered;

    await ctx[row.hold]();

    held.release();

    await ctx.settle();
    await ctx.restart();

    const waiting = ctx.requests.length;

    await ctx.resume();
    await ctx.settle();

    expect({ waiting, brought: ctx.readBrought() }).toStrictEqual({
      waiting: 1,
      brought: [
        { first: 1, last: 64, count: 64 },
        { first: 65, last: 65, count: 1 },
      ],
    });
  },
);

test('it answers the user in a pause behind 64 other messages, and starts no turn for a mail that came later', async () => {
  const ctx = await setupTest({ runsWhileHeld: 'user' });

  ctx.script({ text: 'One.' }, { text: 'Two.' }, { text: 'Three.' });

  await ctx.sayMany(1, 64, false);
  await ctx.pause();
  await ctx.sayMany(65, 1);
  await ctx.settle();
  await ctx.tell('Row 66.');
  await ctx.settle();

  const paused = ctx.requests.length;

  await ctx.resume();
  await ctx.settle();

  expect({ paused, brought: ctx.readBrought() }).toStrictEqual({
    paused: 2,
    brought: [
      { first: 1, last: 64, count: 64 },
      { first: 65, last: 65, count: 1 },
      { first: 66, last: 66, count: 1 },
    ],
  });
});

test('it starts no turn in a pause for a mail once a crash came between the end of a full turn of the user and the next', async () => {
  const ctx = await setupTest({ runsWhileHeld: 'user' });

  const held = ctx.scriptHeld({ text: 'One.' });

  ctx.script({ text: 'Two.' });

  await ctx.sayMany(1, 63, false);
  await ctx.sayMany(64, 1);

  await held.entered;

  await ctx.tell('Row 65.');
  await ctx.pause();

  // The next read of what waits comes once the turn has ended.
  ctx.hooks.reading = () => {
    delete ctx.hooks.reading;

    return ctx.crash();
  };

  held.release();

  await ctx.settle();
  await ctx.waitForStart();
  await ctx.settle();

  const paused = ctx.requests.length;

  const log = await ctx.readLog();

  await ctx.resume();
  await ctx.settle();

  expect({ paused, log, brought: ctx.readBrought() }).toStrictEqual({
    paused: 1,
    log: ['said: One.', 'turn finished'],
    brought: [
      { first: 1, last: 64, count: 64 },
      { first: 65, last: 65, count: 1 },
    ],
  });
});

test('it reads what a full turn left once when a crash came between the two turns', async () => {
  const ctx = await setupTest();

  const held = ctx.scriptHeld({ text: 'One.' });

  ctx.script({ text: 'Two.' });

  await ctx.pause();
  await ctx.sayMany(1, 1);
  await ctx.sayMany(2, 65, false);
  await ctx.resume();

  await held.entered;

  ctx.hooks.reading = () => {
    delete ctx.hooks.reading;

    return ctx.crash();
  };

  held.release();

  await ctx.settle();
  await ctx.waitForStart();
  await ctx.settle();

  expect(ctx.readBrought()).toStrictEqual([
    { first: 1, last: 64, count: 64 },
    { first: 65, last: 66, count: 2 },
  ]);
});

test('it opens one turn for a mail and a message that wakes nobody, both left behind a full turn that a later step finished', async () => {
  const ctx = await setupTest();

  ctx.script(
    { fail: { error: 'overloaded', detail: 'the provider is busy' } },
    { text: 'One.' },
    { text: 'Two.' },
  );

  await ctx.pause();
  await ctx.sayMany(1, 64);
  await ctx.tell('Row 65.');
  await ctx.sayMany(66, 1, false);
  await ctx.resume();
  await ctx.settle();

  ctx.clock.advance(300_000);

  await ctx.settle();

  expect(ctx.readBrought()).toStrictEqual([
    { first: 1, last: 64, count: 64 },
    { first: undefined, last: undefined, count: 0 },
    { first: 65, last: 66, count: 2 },
  ]);
});

test('it opens no turn before its time for a message set for later that a full turn left', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'One.' }, { text: 'Two.' });

  await ctx.pause();
  await ctx.sayMany(1, 64);
  await ctx.say('Row 65.', { atMs: 9_000_000 });
  await ctx.resume();
  await ctx.settle();

  const early = ctx.requests.length;

  ctx.clock.advance(9_000_000);

  await ctx.settle();

  expect({ early, brought: ctx.readBrought().at(-1) }).toStrictEqual({
    early: 1,
    brought: { first: 65, last: 65, count: 1 },
  });
});

test('it starts no turn in a pause for a mail when the user started afresh as the turn before it ran', async () => {
  const ctx = await setupTest();

  const held = ctx.scriptHeld({ fail: { error: 'overloaded', detail: 'the provider is busy' } });

  ctx.script({ text: 'Two.' });

  await ctx.sayMany(1, 1);

  await held.entered;

  await ctx.startFresh();
  await ctx.tell('Row 2.');
  await ctx.pause();

  held.release();

  await ctx.settle();

  const paused = ctx.requests.length;

  await ctx.resume();
  await ctx.settle();

  expect({ paused, resumed: ctx.requests.length }).toStrictEqual({ paused: 1, resumed: 2 });
});

test('it opens the next turn for a message that wakes nobody and came before the full request went out', async () => {
  const ctx = await setupTest();

  const reached = Promise.withResolvers<void>();
  const queued = Promise.withResolvers<void>();

  ctx.script({ text: 'One.' }, { text: 'Two.' });

  await ctx.pause();
  await ctx.sayMany(1, 64);

  // The model of the turn is read once its messages are taken, in a transaction that the write waits for.
  ctx.hooks.choosing = async () => {
    delete ctx.hooks.choosing;
    reached.resolve();

    await queued.promise;
  };

  await ctx.resume();

  await reached.promise;

  const sent = ctx.sayMany(65, 1, false);

  queued.resolve();

  await sent;

  await ctx.settle();

  expect(ctx.readBrought()).toStrictEqual([
    { first: 1, last: 64, count: 64 },
    { first: 65, last: 65, count: 1 },
  ]);
});

test('it starts no turn in a pause for a mail when the message of the user that woke the step is forgotten', async () => {
  const ctx = await setupTest({ runsWhileHeld: 'user' });

  const reached = Promise.withResolvers<void>();
  const queued = Promise.withResolvers<void>();

  ctx.script({ text: 'One.' });

  await ctx.pause();
  await ctx.tell('Row 1.');

  // The step reads its messages in a transaction, so the forget commits just after.
  ctx.hooks.reading = async () => {
    delete ctx.hooks.reading;
    reached.resolve();

    await queued.promise;
  };

  const said = await ctx.say('Row 2.');

  await reached.promise;

  const forgotten = ctx.forget(said);

  queued.resolve();

  await forgotten;

  await ctx.settle();

  const paused = ctx.requests.length;

  await ctx.resume();
  await ctx.settle();

  expect({ paused, brought: ctx.readBrought() }).toStrictEqual({
    paused: 0,
    brought: [{ first: 1, last: 1, count: 1 }],
  });
});

test('it ends a run in a pause once the only message of the user that it was to read is forgotten', async () => {
  const ctx = await setupTest({ runsWhileHeld: 'user' });

  const reached = Promise.withResolvers<void>();
  const queued = Promise.withResolvers<void>();

  await ctx.plant('tide');
  await ctx.pause();

  // The step reads its messages in a transaction, so the forget commits just after.
  ctx.hooks.reading = async () => {
    delete ctx.hooks.reading;
    reached.resolve();

    await queued.promise;
  };

  const said = await ctx.sayTo('tide', 'Check the tide.');

  await reached.promise;

  const forgotten = ctx.forget(said, 'tide');

  queued.resolve();

  await forgotten;

  await ctx.settle();

  expect(ctx.turnEnds.map((end) => end.outcome)).toStrictEqual(['finished']);
});
