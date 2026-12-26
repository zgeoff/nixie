import { expect, test } from 'bun:test';
import { LETTER_WAIT_MS } from '../../test-utils/build-yard.ts';
import { startTalkHost } from '../../test-utils/start-talk-host.ts';

function setupTest() {
  return startTalkHost();
}

test('it cuts off the answer being written, and the next turn answers from the new message', async () => {
  const ctx = await setupTest();

  const cut = ctx.scriptHeld({ text: 'The beans go in on Friday.' });

  ctx.script({ text: 'Saturday it is.' });

  await ctx.post('When do the beans go in?');

  await cut.entered;

  await ctx.post('Make that Saturday.');
  await ctx.settle();

  expect({
    texts: await ctx.readTexts(),
    turns: await ctx.readTurns(),
    requests: ctx.requests.length,
  }).toStrictEqual({
    texts: ['When do the beans go in?', 'Make that Saturday.', 'Saturday it is.'],
    turns: [
      { outcome: 'interrupted', tools: [] },
      { outcome: 'finished', tools: [] },
    ],
    requests: 2,
  });

  // The next turn still has the message that the cut one had.
  expect(JSON.stringify(ctx.requests[1])).toContain('When do the beans go in?');
});

test('it lets a tool at work finish, and the same turn then answers the message', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'yard_dig', input: { bed: 'north' } }] },
    { text: 'Dug, and Saturday is fine.' },
  );

  await ctx.post('Dig the north bed.');
  await ctx.jobs.get('north').begun.promise;
  await ctx.post('Is Saturday fine?');
  await ctx.settle();

  ctx.jobs.get('north').finish.resolve();

  await ctx.settle();

  expect({ texts: await ctx.readTexts(), turns: await ctx.readTurns() }).toStrictEqual({
    texts: ['Dig the north bed.', 'Is Saturday fine?', 'Dug, and Saturday is fine.'],
    turns: [{ outcome: 'finished', tools: [{ name: 'yard_dig', outcome: 'done' }] }],
  });
});

test('it holds a message that comes as the first of two tools works until both have finished', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      toolUses: [
        { name: 'yard_dig', input: { bed: 'north' } },
        { name: 'yard_dig', input: { bed: 'south' } },
      ],
    },
    { text: 'Both are dug, and Saturday is fine.' },
  );

  await ctx.post('Dig the north bed, then the south one.');
  await ctx.jobs.get('north').begun.promise;
  await ctx.settle();

  const begunBefore = [...ctx.jobs.started];

  await ctx.post('Is Saturday fine?');

  ctx.jobs.get('north').finish.resolve();

  await ctx.jobs.get('south').begun.promise;
  await ctx.settle();

  const requestsBefore = ctx.requests.length;

  ctx.jobs.get('south').finish.resolve();

  await ctx.settle();

  expect({
    begunBefore,
    requestsBefore,
    texts: await ctx.readTexts(),
    turns: await ctx.readTurns(),
  }).toStrictEqual({
    begunBefore: ['north'],
    requestsBefore: 1,
    texts: [
      'Dig the north bed, then the south one.',
      'Is Saturday fine?',
      'Both are dug, and Saturday is fine.',
    ],
    turns: [
      {
        outcome: 'finished',
        tools: [
          { name: 'yard_dig', outcome: 'done' },
          { name: 'yard_dig', outcome: 'done' },
        ],
      },
    ],
  });
});

test('it answers two messages in a row in the last turn', async () => {
  const ctx = await setupTest();

  // Whichever turn asks, the last answer is the one that stays.
  const first = ctx.scriptHeld({ text: 'One moment.' });

  ctx.script({ text: 'Both are done.' });

  await Promise.all([ctx.post('Order the peas.'), ctx.post('Order the figs.')]);

  await first.entered;

  await ctx.post('And the plums.');
  await ctx.settle();

  const texts = await ctx.readTexts();
  const turns = await ctx.readTurns();

  expect({ last: texts.at(-1), outcome: turns.at(-1)?.outcome }).toStrictEqual({
    last: 'Both are done.',
    outcome: 'finished',
  });

  expect(JSON.stringify(ctx.requests.at(-1))).toContain('Order the figs.');
});

test('it answers a message that came as a tool ended, before the next request', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'yard_dig', input: { bed: 'north' } }] },
    { text: 'First try.' },
    { text: 'Second try.' },
  );

  await ctx.post('Dig the north bed.');
  await ctx.jobs.get('north').begun.promise;

  ctx.jobs.get('north').finish.resolve();

  await ctx.post('Now the south bed.');
  await ctx.settle();

  const turns = await ctx.readTurns();
  const texts = await ctx.readTexts();

  expect({ last: turns.at(-1)?.outcome, isAnswered: texts.at(-1)?.endsWith('try.') }).toStrictEqual(
    {
      last: 'finished',
      isAnswered: true,
    },
  );

  expect(JSON.stringify(ctx.requests.at(-1))).toContain('Now the south bed.');
});

test.each(['restart', 'crash'] as const)(
  'it answers a message that cut in just before a %s',
  async (stop) => {
    const ctx = await setupTest();

    const cut = ctx.scriptHeld({ text: 'The beans go in on Friday.' });

    ctx.script({ text: 'Saturday it is.' });

    await ctx.post('When do the beans go in?');

    await cut.entered;

    await ctx.post('Make that Saturday.');
    await ctx[stop]();
    await ctx.settle();

    expect({ texts: await ctx.readTexts(), turns: await ctx.readTurns() }).toStrictEqual({
      texts: ['When do the beans go in?', 'Make that Saturday.', 'Saturday it is.'],
      turns: [
        { outcome: 'interrupted', tools: [] },
        { outcome: 'finished', tools: [] },
      ],
    });
  },
);

test('it holds a message that comes after a restart until the tool that it cut off has run again', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'yard_mail', input: { to: 'Ana' } }] },
    { text: 'It is on its way, and Saturday is fine.' },
  );

  await ctx.post('Mail the seed list to Ana.');
  await ctx.jobs.get('Ana').begun.promise;
  await ctx.restart();
  await ctx.post('Is Saturday fine?');
  await ctx.settle();

  const requestsBefore = ctx.requests.length;

  // The second run of the tool stops waiting for its letter.
  ctx.advanceClock(LETTER_WAIT_MS);

  await ctx.settle();

  expect({
    requestsBefore,
    texts: await ctx.readTexts(),
    turns: await ctx.readTurns(),
  }).toStrictEqual({
    requestsBefore: 1,
    texts: [
      'Mail the seed list to Ana.',
      'Is Saturday fine?',
      'It is on its way, and Saturday is fine.',
    ],
    turns: [{ outcome: 'finished', tools: [{ name: 'yard_mail', outcome: 'sending' }] }],
  });
});
