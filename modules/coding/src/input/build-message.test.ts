import { expect, test } from 'bun:test';
import { startCodingHost } from '../test-utils/start-coding-host.ts';

test('it wakes the thread that asked with the answer', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.openThread('side');

  const codingID = await ctx.start('home');
  const sent = await ctx.readAs('side', 'coding.message', { codingID, text: 'How far are you?' });

  ctx.outside.say('session-1', { kind: 'answered', messageRef: 'message-1', text: 'Half way.' });

  await ctx.runWorker('coding.follow');

  const home = await ctx.readHeard('home');
  const side = await ctx.readHeard('side');

  expect({ sent, home, side }).toStrictEqual({
    sent: { codingID, messageID: 'message-1' },
    home: [],
    side: [
      {
        value: { codingID, name: 'Fix the gate', what: 'answered', text: 'Half way.' },
        isWaking: true,
      },
    ],
  });
});

test('it gives the answer to your own message to the thread of the session', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  await ctx.readAs(null, 'coding.message', { codingID, text: 'How far are you?' });

  ctx.outside.say('session-1', { kind: 'answered', messageRef: 'message-1', text: 'Half way.' });

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toMatchObject([{ value: { what: 'answered', text: 'Half way.' } }]);
});

test('it hears that a session ended without an answer', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  await ctx.readAs('home', 'coding.message', { codingID, text: 'How far are you?' });

  ctx.outside.changeSession('session-1', { state: 'ended', lastReply: 'The gate closes.' });

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toMatchObject([{ value: { what: 'unanswered' } }, { value: { what: 'ended' } }]);
});

test('it leaves out an answer to a message that nixie never sent', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');

  ctx.outside.say('session-1', { kind: 'answered', messageRef: 'other-9', text: 'Half way.' });

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toStrictEqual([]);
});

test('it hears the answer when the reply to the message was lost', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.loseNextReply('message');

  const sent = ctx.callAs('home', 'coding.message', { codingID, text: 'How far are you?' });

  await ctx.advance(0);

  ctx.outside.say('session-1', { kind: 'answered', messageRef: 'message-1', text: 'Half way.' });

  await ctx.runWorker('coding.follow');

  const before = await ctx.readHeard('home');

  await ctx.advance(60_000);

  await sent;

  await ctx.runWorker('coding.follow');

  const after = await ctx.readHeard('home');

  expect({ before, after }).toMatchObject({
    before: [],
    after: [{ value: { what: 'answered', text: 'Half way.' } }],
  });
});

test('it hears that a session ended while the message to it was still out', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.openThread('side');

  const codingID = await ctx.start('home');

  const held = ctx.outside.holdNextReply('message');
  const sending = ctx.readAs('side', 'coding.message', { codingID, text: 'How far are you?' });

  await held.reached;

  ctx.outside.changeSession('session-1', { state: 'ended' });

  await ctx.runWorker('coding.follow');

  held.release();

  await sending;

  await ctx.runWorker('coding.follow');

  const side = await ctx.readHeard('side');

  expect(side).toMatchObject([{ value: { what: 'unanswered' }, isWaking: true }]);
});

test('it hears that a session ended while the message was out, also when it runs again since', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.openThread('side');

  const codingID = await ctx.start('home');

  const held = ctx.outside.holdNextReply('message');
  const sending = ctx.readAs('side', 'coding.message', { codingID, text: 'How far are you?' });

  await held.reached;

  ctx.outside.changeSession('session-1', { state: 'ended' });

  await ctx.runWorker('coding.follow');

  ctx.outside.changeSession('session-1', { state: 'running' });

  await ctx.join('home', 'Fix the gate');

  held.release();

  await sending;

  await ctx.runWorker('coding.follow');

  const side = await ctx.readHeard('side');

  expect(side).toMatchObject([{ value: { what: 'unanswered' }, isWaking: true }]);
});

test('it still waits for the answer of a session that ended once and runs again', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.openThread('side');

  const codingID = await ctx.start('home');

  ctx.outside.changeSession('session-1', { state: 'ended' });

  await ctx.runWorker('coding.follow');

  ctx.outside.changeSession('session-1', { state: 'running' });

  await ctx.join('home', 'Fix the gate');
  await ctx.readAs('side', 'coding.message', { codingID, text: 'How far are you?' });

  ctx.outside.say('session-1', { kind: 'answered', messageRef: 'message-1', text: 'Half way.' });

  await ctx.runWorker('coding.follow');

  const side = await ctx.readHeard('side');

  expect(side).toMatchObject([{ value: { what: 'answered', text: 'Half way.' } }]);
});
