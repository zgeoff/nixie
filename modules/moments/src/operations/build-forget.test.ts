import { expect, test } from 'bun:test';
import { forgetAndReadTraces } from '@heynixie/kernel/test-utils';
import { startMomentHost } from '../test-utils/start-moment-host.ts';

test('it erases a moment and every copy it holds, and leaves the conversation as it was', async () => {
  const ctx = await startMomentHost();
  const look = await ctx.look('the bean bed');
  const last = await ctx.say('It is dry.');
  const kept = await ctx.keep(look, last, { title: 'The secret bed' });

  const target = { momentID: kept.momentID };

  await ctx.you('moments.note', { ...target, version: 1, text: 'Still true.' });

  const traces = await forgetAndReadTraces(ctx.host(), {
    words: 'The secret bed',
    forget: () => ctx.you('moments.forget', { ...target, version: 2 }),
  });

  const read = await ctx.you('moments.read', target);
  const record = await ctx.readRecord('home');
  const log = await ctx.host().readOpenedLog();

  expect({
    before: traces.before,
    after: traces.after,
    read,
    words: record.map((message) => message.value),
    copies: log
      .filter((event) => event.envelope.kind === 'moments.tool-use-kept')
      .map((event) => event.texts),
  }).toMatchObject({
    before: expect.arrayContaining(['log: moments.moment-written', 'log: moments.moment-edited']),
    after: [],
    read: { kind: 'refused', refusal: { kind: 'not-found' } },
    words: [{ text: 'It is dry.' }],
    copies: [[]],
  });
});

test('it erases what the conversation was told of a moment that a task kept, and tells it of the forget', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('Draw the plan.', 'plan');
  const kept = await ctx.keep(message, message, { threadID: 'plan' });

  await ctx.you('moments.forget', { momentID: kept.momentID, version: 1 });

  const told = await ctx.readTold();

  expect(told).toStrictEqual([null, `Robin forgot moment ${kept.momentID}`]);
});

test('it keeps a forget from the conversation when nixie is set not to tell', async () => {
  const ctx = await startMomentHost({ tellsForgets: false });
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  await ctx.you('moments.forget', { momentID: kept.momentID, version: 1 });

  const told = await ctx.readTold();

  expect(told).toStrictEqual([]);
});

test('it refuses a forget made from an older version', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  await ctx.you('moments.note', { momentID: kept.momentID, version: 1, text: 'Still true.' });

  const forgotten = await ctx.you('moments.forget', { momentID: kept.momentID, version: 1 });

  expect(forgotten).toMatchObject({ kind: 'refused', refusal: { kind: 'stale', version: 2 } });
});

test('it forgets a moment whose words no longer open', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  await ctx.damage(kept.momentID);

  const forgotten = await ctx.you('moments.forget', { momentID: kept.momentID, version: 1 });
  const found = await ctx.readList({});

  expect(forgotten).toMatchObject({ kind: 'done' });
  expect(found.moments).toStrictEqual([]);
});

test.each([
  ['your note', 'you', 'moments.note', 'text'],
  ['a reflection', 'home', 'moments.reflect', 'text'],
  ['a title that you gave', 'you', 'moments.edit', 'title'],
  ['a title that the thread gave', 'home', 'moments.edit', 'title'],
])(
  'it erases %s from the record of the action that wrote it',
  async (_words, caller, operation, field) => {
    const ctx = await startMomentHost();
    const message = await ctx.post('How is the bean bed?');
    const kept = await ctx.keep(message, message);

    const input = { momentID: kept.momentID, version: 1, [field]: 'the hidden spring' };

    await (caller === 'you' ? ctx.you(operation, input) : ctx.actAs(caller, operation, input));

    const traces = await forgetAndReadTraces(ctx.host(), {
      words: 'the hidden spring',
      forget: () => ctx.you('moments.forget', { momentID: kept.momentID, version: 2 }),
    });

    expect({ before: traces.before, after: traces.after }).toStrictEqual({
      before: expect.arrayContaining(['log: kernel.action-started']),
      after: [],
    });
  },
);
