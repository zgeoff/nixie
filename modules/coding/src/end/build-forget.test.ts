import { expect, test } from 'bun:test';
import { startCodingHost } from '../test-utils/start-coding-host.ts';

test('it removes the session from the list and keeps previous messages and actions', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.say('session-1', { kind: 'note', label: 'blocked', text: 'The hinge is missing.' });

  await ctx.runWorker('coding.follow');
  await ctx.readAs('home', 'coding.steer', { codingID, text: 'Use a brass one.' });
  await ctx.readAs(null, 'coding.stop', { codingID });
  await ctx.runWorker('coding.follow');
  await ctx.readAs(null, 'coding.forget', { codingID });

  const logged = await ctx.readLoggedText();
  const listed = await ctx.readAs(null, 'coding.list', { ended: true });

  expect({
    listed,
    left: [
      'The hinge is missing.',
      'Make the gate close.',
      'Fix the gate',
      'Use a brass one.',
    ].filter((words) => logged.includes(words)),
  }).toStrictEqual({
    listed: { sessions: [] },
    left: ['The hinge is missing.', 'Make the gate close.', 'Fix the gate', 'Use a brass one.'],
  });
});

test('it refuses to forget a session that nixie still follows', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');
  const result = await ctx.callAs(null, 'coding.forget', { codingID });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'still-followed' } });
});

test('it keeps what a read and a search gave once you forget the session', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.changeSession('session-1', { lastReply: 'The latch is cast iron.' });

  await ctx.readAs('home', 'coding.read', { codingID });
  await ctx.readAs('home', 'coding.find-sessions', {});
  await ctx.readAs(null, 'coding.stop', { codingID });
  await ctx.readAs(null, 'coding.forget', { codingID });

  const logged = await ctx.readLoggedText();

  expect(
    ['The latch is cast iron.', 'Fix the gate'].filter((words) => logged.includes(words)),
  ).toStrictEqual(['The latch is cast iron.', 'Fix the gate']);
});
