import { expect, test } from 'bun:test';
import { startCodingHost } from '../test-utils/start-coding-host.ts';

test('it wakes the thread with the question once the session waits', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  await ctx.runWorker('coding.follow');

  ctx.outside.changeSession('session-1', { state: 'waiting', question: 'Oak or pine?' });

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toStrictEqual([
    {
      value: { codingID, name: 'Fix the gate', what: 'waiting', text: 'Oak or pine?' },
      isWaking: true,
    },
  ]);
});

test('it hears what the session said between its start and the first look at it', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');

  ctx.outside.say('session-1', { kind: 'note', label: 'blocked', text: 'The hinge is missing.' });

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toMatchObject([
    { value: { what: 'blocked', text: 'The hinge is missing.' }, isWaking: true },
  ]);
});

test('it tells the thread nothing of an event that it does not watch', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home', { watch: ['blocked'] });

  ctx.outside.say('session-1', { kind: 'note', label: 'progress', text: 'The hinge is on.' });

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toStrictEqual([]);
});

test('it hears a new set of events once you change what the thread watches', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home', { watch: [] });

  await ctx.readAs('home', 'coding.watch', { codingID, events: ['progress', 'progress'] });

  ctx.outside.say('session-1', { kind: 'note', label: 'progress', text: 'The hinge is on.' });

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toMatchObject([{ value: { what: 'progress' } }]);
});

test('it gives the last reply of a session that ended, without a wake when nobody watches the end', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home', { watch: [] });

  ctx.outside.changeSession('session-1', { state: 'ended', lastReply: 'The gate closes.' });

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toMatchObject([
    { value: { what: 'ended', text: 'The gate closes.' }, isWaking: false },
  ]);
});

test('it takes a session that the service no longer has as ended', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');
  await ctx.runWorker('coding.follow');

  ctx.outside.removeSession('session-1');

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toMatchObject([{ value: { what: 'ended', text: null } }]);
});

test('it finds an end that the trail never named within a minute', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');

  ctx.outside.addSession({ sessionID: 'session-1', state: 'running' });

  await ctx.runWorker('coding.follow');

  ctx.outside.addSession({ sessionID: 'session-1', state: 'ended', lastReply: 'All done.' });

  await ctx.advance(60_000);
  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toMatchObject([{ value: { what: 'ended', text: 'All done.' } }]);
});

test('it goes on hearing a session that was out of reach', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');
  await ctx.runWorker('coding.follow');

  ctx.outside.changeSession('session-1', { state: 'gone' });

  await ctx.runWorker('coding.follow');

  ctx.outside.changeSession('session-1', { state: 'running' });
  ctx.outside.say('session-1', { kind: 'note', label: 'decision', text: 'Oak it is.' });

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toMatchObject([
    { value: { what: 'gone' } },
    { value: { what: 'decision', text: 'Oak it is.' } },
  ]);
});

test('it tells nothing twice after a crash', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');

  ctx.outside.say('session-1', { kind: 'note', label: 'blocked', text: 'The hinge is missing.' });

  await ctx.runWorker('coding.follow');
  await ctx.crash();
  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toHaveLength(1);
});

test('it hears what a session said while nixie was off', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');
  await ctx.runWorker('coding.follow');
  await ctx.restart();

  ctx.outside.say('session-1', { kind: 'note', label: 'blocked', text: 'The hinge is missing.' });

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toMatchObject([{ value: { what: 'blocked' } }]);
});

test('it follows two sessions over the one trail', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');
  await ctx.runWorker('coding.follow');

  ctx.outside.say('session-1', { kind: 'note', label: 'blocked', text: 'The hinge is missing.' });

  await ctx.start('home', { name: 'Oil the lock' });

  ctx.outside.say('session-2', { kind: 'note', label: 'blocked', text: 'No oil is left.' });

  await ctx.runWorker('coding.follow');
  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard.map((message) => message.value)).toIncludeSamePartialMembers([
    { text: 'The hinge is missing.' },
    { text: 'No oil is left.' },
  ]);
});

test('it tells the thread that started the ended one', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.openThread('side', 'home');
  await ctx.start('side');
  await ctx.endThread('side');

  ctx.outside.say('session-1', { kind: 'note', label: 'blocked', text: 'The hinge is missing.' });

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toMatchObject([{ value: { what: 'blocked' }, isWaking: true }]);
});

test('it stops waking a thread that keeps writing back to the session', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  for (const text of ['One.', 'Two.', 'Three.', 'Four.']) {
    ctx.outside.say('session-1', { kind: 'note', label: 'decision', text });

    await ctx.runWorker('coding.follow');
    await ctx.readAs('home', 'coding.steer', { codingID, text: 'Go on.' });
  }

  const heard = await ctx.readHeard('home');

  expect(heard.map((message) => message.isWaking)).toStrictEqual([true, true, true, false]);
});

test('it counts the wakes from the start again once something else wakes the thread', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  for (const text of ['One.', 'Two.', 'Three.', 'Four.']) {
    ctx.outside.say('session-1', { kind: 'note', label: 'decision', text });

    await ctx.runWorker('coding.follow');
    await ctx.readAs('home', 'coding.steer', { codingID, text: 'Go on.' });
  }

  await ctx.tellThread('home', 'question-1');

  ctx.outside.say('session-1', { kind: 'note', label: 'decision', text: 'Five.' });

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard.at(-1)?.isWaking).toBe(true);
});
