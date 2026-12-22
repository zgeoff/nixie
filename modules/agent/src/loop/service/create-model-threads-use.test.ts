import { expect, test } from 'bun:test';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/start-garden.ts';

async function setupTest(options: GardenOptions = {}) {
  const garden = await startGarden(options);

  return {
    ...garden,

    // Everything one request says, as one text.
    readRequest: (index: number) => JSON.stringify(garden.requests[index]?.messages ?? null),
  };
}

test('#startFresh opens the next turn on a transcript with no word of the one before', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Beans, noted.' }, { text: 'Hello.' });

  await ctx.say('The beans are in the shed.');
  await ctx.settle();
  await ctx.startFresh();
  await ctx.say('Hi.');
  await ctx.settle();

  const [before, after] = ctx.requests;

  const kinds = await ctx.readRecordKinds();

  expect({
    messages: after?.messages,
    isSameCache: before?.cacheKey === after?.cacheKey,
    turns: kinds.filter((kind) => kind === 'input'),
  }).toStrictEqual({
    messages: [{ role: 'user', text: expect.stringContaining('\nHi.\n') }],
    isSameCache: false,
    turns: ['input', 'input'],
  });
});

test('#startFresh keeps nothing when a crash cuts its commit, and starts afresh when asked again', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Beans, noted.' }, { text: 'Yes.' }, { text: 'Hello.' });

  await ctx.say('The beans are in the shed.');
  await ctx.settle();

  void ctx.startFreshAndCrash();

  await ctx.waitForStart();
  await ctx.say('Do you still know?');
  await ctx.settle();
  await ctx.startFresh();
  await ctx.say('Hi.');
  await ctx.settle();

  expect([
    ctx.readRequest(1).includes('shed'),
    ctx.readRequest(2).includes('shed'),
    ctx.readRequest(2).includes('Do you still know?'),
  ]).toStrictEqual([true, false, false]);
});

test('#startFresh lets an open turn end in its own transcript first', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script({ text: 'Beans, noted.', gate: gate.promise }, { text: 'Hello.' });

  await ctx.say('The beans are in the shed.');
  await ctx.settle();
  await ctx.startFresh();

  gate.resolve();

  await ctx.settle();
  await ctx.say('Hi.');
  await ctx.settle();

  expect({ log: await ctx.readLog(), words: ctx.requests[1]?.messages }).toStrictEqual({
    log: ['said: Beans, noted.', 'turn finished', 'said: Hello.', 'turn finished'],
    words: [{ role: 'user', text: expect.stringContaining('\nHi.\n') }],
  });
});

test('#startFresh brings nothing back when a forget reaches the old transcript, or rebuilds the new one', async () => {
  const ctx = await setupTest();

  ctx.script(
    { text: 'Beans, noted.' },
    { text: 'Peas, noted.' },
    { text: 'Hello.' },
    { text: 'Leeks, noted.' },
    { text: 'Still here.' },
  );

  const beans = await ctx.say('The beans are in the shed.');

  await ctx.settle();
  await ctx.say('The peas are in the attic.');
  await ctx.settle();
  await ctx.startFresh();
  await ctx.forget(beans);

  const hi = await ctx.say('Hi.');

  await ctx.settle();
  await ctx.say('The leeks are in the cellar.');
  await ctx.settle();
  await ctx.forget(hi);
  await ctx.say('Are you there?');
  await ctx.settle();

  const old = ['shed', 'attic', 'Beans', 'Peas'];

  expect({
    fresh: old.filter((word) => ctx.readRequest(2).includes(word)),
    rebuilt: old.filter((word) => ctx.readRequest(4).includes(word)),
    isRebuilt: ctx.readRequest(4).includes('nixie cleared your transcript'),
    kept: ctx.readRequest(4).includes('cellar'),
  }).toStrictEqual({ fresh: [], rebuilt: [], isRebuilt: true, kept: true });
});

test('#startFresh gives the new transcript a late result of the work before with its own words alone', async () => {
  const ctx = await setupTest({ asks: ['garden.dig'] });

  ctx.script(
    { calls: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { text: 'Asked about the shed.' },
    { text: 'Good.' },
  );

  await ctx.say('Dig the north bed by the shed.');
  await ctx.settle();
  await ctx.startFresh();
  await ctx.approve();

  expect(ctx.requests[2]?.messages).toStrictEqual([
    {
      role: 'user',
      text: expect.stringMatching(
        /^<system-message [^>]+>\nLate: Digs a bed\. The north bed is dug\.\n<\/system-message [^>]+>$/u,
      ),
    },
  ]);
});

test('#startFresh leaves out why a turn failed when the new transcript is rebuilt', async () => {
  const ctx = await setupTest();

  ctx.script(
    { fail: { error: 'auth', detail: 'bad key' } },
    { text: 'Hello.' },
    { text: 'Still here.' },
  );

  await ctx.say('The beans are in the shed.');
  await ctx.settle();
  await ctx.startFresh();

  const hi = await ctx.say('Hi.');

  await ctx.settle();
  await ctx.forget(hi);
  await ctx.say('Are you there?');
  await ctx.settle();

  expect({
    log: await ctx.readLog(),
    hasNotice: ctx.readRequest(2).includes('refused the credential'),
    hasReply: ctx.readRequest(2).includes('Hello.'),
  }).toStrictEqual({
    log: [
      'said: nixie could not answer: the model provider refused the credential. Check the model key, then write again.',
      'turn failed',
      'said: Hello.',
      'turn finished',
      'said: Still here.',
      'turn finished',
    ],
    hasNotice: false,
    hasReply: true,
  });
});
