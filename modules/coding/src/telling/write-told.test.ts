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

test('it goes on waking a thread for a session that the thread never writes to', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');

  for (const count of Array.from({ length: 25 }).keys()) {
    ctx.outside.say('session-1', {
      kind: 'note',
      label: 'blocked',
      text: `Hinge ${String(count)} is gone.`,
    });

    await ctx.runWorker('coding.follow');
  }

  const heard = await ctx.readHeard('home');

  expect(heard.filter((message) => message.isWaking)).toHaveLength(25);
});

test('it keeps what a paused session says until you resume it', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  const only = { type: 'coding.session', id: codingID };

  await ctx.readAs(null, 'kernel.pause', { only });

  ctx.outside.say('session-1', { kind: 'note', label: 'blocked', text: 'The hinge is gone.' });

  await ctx.runWorker('coding.follow');

  const inPause = await ctx.readHeard('home');
  const page = await ctx.readAs(null, 'coding.open', { codingID });

  await ctx.readAs(null, 'kernel.resume', { only });
  await ctx.runWorker('coding.follow');

  const after = await ctx.readHeard('home');

  expect({ inPause, page, after }).toMatchObject({
    inPause: [],
    page: { isPaused: true, history: [{ what: 'blocked', text: 'The hinge is gone.' }] },
    after: [{ value: { what: 'blocked', text: 'The hinge is gone.' }, isWaking: true }],
  });
});

test('it hears a session while nixie is paused, and lets a stop through', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  await ctx.readAs(null, 'kernel.pause', {});

  ctx.outside.say('session-1', { kind: 'note', label: 'blocked', text: 'The hinge is gone.' });

  await ctx.runWorker('coding.follow');

  const steered = await ctx.sendAs('home', 'coding.steer', { codingID, text: 'Use wire.' });
  const heard = await ctx.readHeard('home');
  const stopped = await ctx.readAs(null, 'coding.stop', { codingID });

  await ctx.readAs(null, 'kernel.resume', {});
  await ctx.advance(0);

  expect({
    steered,
    heard,
    stopped,
    calls: ctx.outside.calls.map((call) => call.call).filter((call) => call !== 'read'),
  }).toMatchObject({
    steered: { kind: 'sending' },
    heard: [{ value: { what: 'blocked' } }],
    stopped: { state: 'ended' },
    calls: ['start', 'stop'],
  });
});

test('it hears one session while the machine of another gives no answer', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');
  await ctx.start('home', { name: 'Paint the shed' });

  ctx.outside.silenceSession('session-1');
  ctx.outside.changeSession('session-1', { state: 'idle' });
  ctx.outside.say('session-2', { kind: 'note', label: 'blocked', text: 'The tin is empty.' });

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toMatchObject([{ value: { name: 'Paint the shed', text: 'The tin is empty.' } }]);
});

test('it hears a new question of a session that still waits', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');

  ctx.outside.changeSession('session-1', { state: 'waiting', question: 'Oak or pine?' });

  await ctx.runWorker('coding.follow');

  ctx.outside.changeSession('session-1', { question: 'Nails or screws?' });

  await ctx.runWorker('coding.follow');
  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toMatchObject([
    { value: { what: 'waiting', text: 'Oak or pine?' } },
    { value: { what: 'waiting', text: 'Nails or screws?' } },
  ]);
});

test('it shows the question of a session that waited when you joined it, and wakes nobody', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.addSession({ sessionID: 'shed', state: 'waiting', question: 'Red or green?' });

  const codingID = await ctx.join('home', 'Paint the shed');

  await ctx.runWorker('coding.follow');

  const page = await ctx.readAs(null, 'coding.open', { codingID });
  const heard = await ctx.readHeard('home');

  expect({ page, heard }).toMatchObject({
    page: { state: 'waiting', question: 'Red or green?' },
    heard: [],
  });
});

test('it hears the end of a session that had ended before its start came back', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.loseNextReply('start');

  await ctx.sendAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  ctx.outside.changeSession('session-1', { state: 'ended', lastReply: 'It closes.' });

  await ctx.advance(60_000);
  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');
  const atWork = await ctx.readAs(null, 'coding.list', {});

  expect({ heard, atWork }).toMatchObject({
    heard: [{ value: { what: 'ended', text: 'It closes.' }, isWaking: true }],
    atWork: { sessions: [] },
  });
});

test.each([
  { name: 'counts a round', limit: 1, isWaking: [true, false] },
  { name: 'wakes the thread with no limit', limit: 0, isWaking: [true, true] },
])('it $name for what a session says while a steer is still out', async (row) => {
  const ctx = await startCodingHost();

  ctx.setWakeLimit(row.limit);

  await ctx.connect();

  const codingID = await ctx.start('home');

  await ctx.readAs('home', 'coding.steer', { codingID, text: 'Go on.' });

  ctx.outside.say('session-1', { kind: 'note', label: 'decision', text: 'One.' });

  await ctx.runWorker('coding.follow');

  const held = ctx.outside.holdNextReply('steer');
  const steering = ctx.readAs('home', 'coding.steer', { codingID, text: 'Go on.' });

  await held.reached;

  ctx.outside.say('session-1', { kind: 'note', label: 'decision', text: 'Two.' });

  await ctx.runWorker('coding.follow');

  held.release();

  await steering;

  const heard = await ctx.readHeard('home');

  expect(heard.map((message) => message.isWaking)).toStrictEqual([...row.isWaking]);
});

test('it hears the question of a session that first waited with none, and shows none once it is gone', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.changeSession('session-1', { state: 'waiting' });

  await ctx.runWorker('coding.follow');

  ctx.outside.changeSession('session-1', { question: 'Oak or pine?' });

  await ctx.runWorker('coding.follow');

  ctx.outside.changeSession('session-1', { question: null });

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');
  const page = await ctx.readAs(null, 'coding.open', { codingID });

  expect({ texts: heard.map((message) => message.value), page }).toMatchObject({
    texts: [{ text: null }, { text: 'Oak or pine?' }],
    page: { state: 'waiting', question: null },
  });
});
