import { expect, test } from 'bun:test';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/types.ts';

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

test('#startFresh brings nothing back from before an earlier fresh start while a turn is open', async () => {
  const ctx = await setupTest();

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { text: 'Beans, noted.' },
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }], gate: gate.promise },
    { text: 'Dug.' },
  );

  await ctx.say('The beans are in the shed.');
  await ctx.settle();
  await ctx.startFresh();
  await ctx.say('Dig the north bed.');
  await ctx.settle();
  await ctx.startFresh();

  gate.resolve();

  await ctx.settle();

  expect({
    hasOld: ctx.readRequest(2).includes('shed'),
    hasTurn: ctx.readRequest(2).includes('Dig the north bed.'),
  }).toStrictEqual({ hasOld: false, hasTurn: true });
});

test('#startFresh keeps a late result that comes while a turn is open for the new transcript', async () => {
  const ctx = await setupTest({ asks: ['garden.dig'], hasPlanting: true });

  const gate = Promise.withResolvers<void>();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    {
      text: 'Looking.',
      toolUses: [{ name: 'garden_plant', input: { bed: 'south' } }],
      gate: gate.promise,
    },
    { text: 'Asked about the shed.' },
    { text: 'Good.' },
  );

  await ctx.say('Dig the north bed by the shed.');
  await ctx.settle();
  await ctx.startFresh();
  await ctx.approve();

  gate.resolve();

  await ctx.settle();

  expect({
    old: ctx.readRequest(2).includes('Late:'),
    fresh: ctx.requests[3]?.messages,
  }).toStrictEqual({
    old: false,
    fresh: [
      {
        role: 'user',
        text: expect.stringMatching(
          /^<system-message [^>]+>\nLate: Digs a bed\. The north bed is dug\.\n<\/system-message [^>]+>$/u,
        ),
      },
    ],
  });
});

test('#startFresh keeps a message for the new transcript when both come as an open turn picks its next step', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    { text: 'Dug.' },
    { text: 'Hello.' },
  );

  const reached = Promise.withResolvers<void>();
  const queued = Promise.withResolvers<void>();

  ctx.hooks.choosing = async () => {
    if (ctx.dug.length === 1) {
      reached.resolve();

      await queued.promise;
    }
  };

  await ctx.say('Dig the north bed by the shed.');

  await reached.promise;

  // The model is read in a transaction, so both writes wait for it and commit just after.
  const written = Promise.all([ctx.startFresh(), ctx.say('Hi.')]);

  queued.resolve();

  await written;

  await ctx.settle();

  expect({
    old: ctx.readRequest(1).includes('Hi.'),
    fresh: ctx.requests[2]?.messages,
  }).toStrictEqual({
    old: false,
    fresh: [{ role: 'user', text: expect.stringContaining('\nHi.\n') }],
  });
});

test.each([
  { waits: 'to retry its model', isModelSet: true },
  { waits: 'for a model', isModelSet: false },
])(
  '#startFresh ends an open turn that waits $waits once a message comes for the new transcript',
  async (row) => {
    const ctx = await setupTest();

    ctx.script({ fail: { error: 'overloaded', detail: 'busy' } }, { text: 'Hello.' });

    ctx.model.isSet = row.isModelSet;

    await ctx.say('The beans are in the shed.');
    await ctx.settle();
    await ctx.startFresh();
    await ctx.say('Hi.');
    await ctx.settle();

    const log = await ctx.readLog();

    ctx.model.isSet = true;

    ctx.clock.advance(60_000);

    await ctx.settle();

    expect({ log: log[0], words: ctx.requests.at(-1)?.messages }).toStrictEqual({
      log: 'turn interrupted',
      words: [{ role: 'user', text: expect.stringContaining('\nHi.\n') }],
    });
  },
);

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
    isRebuilt: ctx.readRequest(4).includes('These are the recent messages of this thread'),
    kept: ctx.readRequest(4).includes('cellar'),
  }).toStrictEqual({ fresh: [], rebuilt: [], isRebuilt: false, kept: true });
});

test('#startFresh gives the new transcript a late result of the work before with its own words alone', async () => {
  const ctx = await setupTest({ asks: ['garden.dig'] });

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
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
    { fail: { error: 'billing', detail: 'no credit' } },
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
    hasNotice: ctx.readRequest(2).includes('refused the request for the account'),
    hasReply: ctx.readRequest(2).includes('Hello.'),
  }).toStrictEqual({
    log: [
      'turn failed: nixie could not answer: the model provider refused the request for the account (billing, quota or account limits). Check the provider account, then write again.',
      'said: Hello.',
      'turn finished',
      'said: Still here.',
      'turn finished',
    ],
    hasNotice: false,
    hasReply: true,
  });
});

test('#readTurnState tells an open turn from one that is over or interrupted, and from none', async () => {
  const ctx = await setupTest();
  const none = await ctx.readTurnState('bed');

  const reply = ctx.scriptHeld({ text: 'Dug.' });

  await ctx.say('Dig.');

  await reply.entered;

  const open = await ctx.readTurnState('bed');

  await ctx.interrupt();
  await ctx.settle();

  const interrupted = await ctx.readTurnState('bed');

  ctx.script({ text: 'Dug.' });

  await ctx.say('Dig again.');
  await ctx.settle();

  expect([none, open, interrupted, await ctx.readTurnState('bed')]).toStrictEqual([
    null,
    'asking',
    'interrupted',
    'over',
  ]);
});

test('#readTurnState tells a turn that ended silently from one with an empty reply', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'turn_end_silently', input: {} }] }, { text: '' });

  await ctx.say('Dig.');
  await ctx.settle();

  const silent = await ctx.readTurnState('bed');

  await ctx.say('Dig again.');
  await ctx.settle();

  expect([silent, await ctx.readTurnState('bed')]).toStrictEqual(['silent', 'over']);
});

test('#readTurnState tells a request that is out, also on a second try, from a wait between tries', async () => {
  const ctx = await setupTest();

  ctx.script({ fail: { error: 'overloaded', detail: 'busy' } });

  await ctx.say('Dig.');
  await ctx.settle();

  const waiting = await ctx.readTurnState('bed');

  const reply = ctx.scriptHeld({ text: 'Dug.' });

  ctx.clock.advance(60_000);

  await reply.entered;

  const trying = await ctx.readTurnState('bed');

  reply.release();

  await ctx.settle();

  expect([waiting, trying, await ctx.readTurnState('bed')]).toStrictEqual([
    'open',
    'asking',
    'over',
  ]);
});

test('#readTurnState tells a request for a summary of the transcript from one of the turn itself', async () => {
  const ctx = await setupTest();

  ctx.model.contextWindow = 1000;

  const usage = { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 };

  ctx.script({ text: 'Dug.', usage });

  await ctx.say('Dig.');
  await ctx.settle();

  const summary = ctx.scriptHeld({ text: 'I dug.' });

  await ctx.say('Dig again.');

  await summary.entered;

  const during = await ctx.readTurnState('bed');

  ctx.script({ text: 'Dug again.' });
  summary.release();

  await ctx.settle();

  expect([during, await ctx.readTurnState('bed')]).toStrictEqual(['summing-up', 'over']);
});

test('#stop tells whoever prices requests of the one that was out, once, and records its end', async () => {
  const ctx = await setupTest();

  const reply = ctx.scriptHeld({ text: 'Dug.' });

  await ctx.plant('shed');
  await ctx.sayTo('shed', 'Dig.');

  await reply.entered;

  await ctx.stopRun('shed');

  reply.release();

  await ctx.settle();

  const records = await ctx.readRecords('shed');

  expect({
    priced: ctx.priced.map((end) => [end.threadID, end.run?.id, end.purpose, end.cutBy, end.usage]),
    ends: records.filter((record) => record.kind === 'request-ended').length,
  }).toStrictEqual({ priced: [['shed', 'run-shed', 'turn', 'user', null]], ends: 1 });
});
