import { expect, test } from 'bun:test';
import { startCodingHost } from '../test-utils/start-coding-host.ts';

test('it types the text into the session', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');
  const result = await ctx.readAs('home', 'coding.steer', { codingID, text: 'Use oak.' });

  expect({ result, last: ctx.outside.calls.at(-1) }).toStrictEqual({
    result: { codingID },
    last: { call: 'steer', sessionID: 'session-1', text: 'Use oak.' },
  });
});

test('it types an answer to a plain question in a waiting session', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.changeSession('session-1', { state: 'waiting', question: 'Oak or pine?' });

  const result = await ctx.readAs('home', 'coding.steer', { codingID, text: 'Use oak.' });

  expect({ result, last: ctx.outside.calls.at(-1) }).toStrictEqual({
    result: { codingID },
    last: { call: 'steer', sessionID: 'session-1', text: 'Use oak.' },
  });
});

test('it tells the caller to use the menu when a permission prompt refuses text, with no card', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.changeSession('session-1', {
    state: 'waiting',
    menu: { text: 'May I check the latch?', token: 'latch-1', options: [] },
  });

  const result = await ctx.callAs('home', 'coding.steer', { codingID, text: 'Go ahead.' });
  const cards = await ctx.readAs(null, 'kernel.questions', { state: 'open' });

  expect({ result, cards }).toMatchObject({
    result: {
      outcome: {
        kind: 'failed',
        reason: expect.stringContaining('Read it and pick with coding_choose'),
      },
    },
    cards: [],
  });
});

test('it never types a text twice when the answer was lost', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.loseNextReply('steer');

  await ctx.sendAs('home', 'coding.steer', { codingID, text: 'Use oak.' });
  await ctx.advance(600_000);

  expect(ctx.outside.calls.filter((call) => call.call === 'steer')).toHaveLength(1);
});
