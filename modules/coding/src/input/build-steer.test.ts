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

test('it types nothing into a session that waits for an answer', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.changeSession('session-1', { state: 'waiting', question: 'Oak or pine?' });

  const result = await ctx.callAs('home', 'coding.steer', { codingID, text: 'Use oak.' });

  expect({ result, calls: ctx.outside.calls.map((call) => call.call) }).toMatchObject({
    result: { outcome: { kind: 'failed', reason: expect.stringContaining('waits for an answer') } },
    calls: ['start', 'read'],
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
