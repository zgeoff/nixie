import { expect, test } from 'bun:test';
import { startCodingHost } from '../test-utils/start-coding-host.ts';

test('it starts a session with the brief word for word, and lists it as running', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');
  const listed = await ctx.readAs('home', 'coding.list', {});

  expect({ calls: ctx.outside.calls, listed }).toStrictEqual({
    calls: [{ call: 'start', text: 'Make the gate close.', key: expect.any(String) }],
    listed: {
      sessions: [
        { codingID, name: 'Fix the gate', state: 'running', how: 'started', lastEventAtMs: null },
      ],
    },
  });
});

test('it asks the rules about the host of the repository', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');

  expect(ctx.judged.at(-1)).toStrictEqual({
    operation: 'coding.start',
    destinations: [{ kind: 'repository-host', id: 'code.example' }],
  });
});

test('it starts one session when the answer to the start was lost', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.loseNextReply('start');

  await ctx.sendAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  await ctx.advance(60_000);

  const listed = await ctx.readAs('home', 'coding.list', {});

  expect({
    calls: ctx.outside.calls.length,
    listed,
    sessions: ctx.outside.listSessions().length,
  }).toMatchObject({
    calls: 2,
    listed: { sessions: [{ state: 'running' }] },
    sessions: 1,
  });
});

test('it starts one session when nixie stops while the start is out', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.loseNextReply('start');

  await ctx.sendAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  await ctx.crash();
  await ctx.advance(60_000);

  const listed = await ctx.readAs('home', 'coding.list', {});

  expect({ listed, sessions: ctx.outside.listSessions().length }).toMatchObject({
    listed: { sessions: [{ name: 'Fix the gate', state: 'running' }] },
    sessions: 1,
  });
});

test('it refuses a start on a machine that you did not name', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const result = await ctx.callAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
    target: 'cellar/default',
  });

  expect({ result, calls: ctx.outside.calls }).toMatchObject({
    result: {
      kind: 'refused',
      refusal: { kind: 'unlisted-target', targets: ['studio/default', 'attic/default'] },
    },
    calls: [],
  });
});

test('it leaves no session at work when the service refuses the start', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.setFailure('start', { kind: 'refused', reason: 'no such branch', canClear: false });

  const result = await ctx.callAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  const listed = await ctx.readAs('home', 'coding.list', {});

  expect({ result, listed }).toMatchObject({
    result: {
      kind: 'sent',
      outcome: { kind: 'failed', reason: 'The coding service refused: no such branch.' },
    },
    listed: { sessions: [] },
  });
});

test('it starts the session once you connect a key that the service takes', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.setFailure('readCursor', { kind: 'key-refused', reason: 'expired' });

  await ctx.sendAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  const refused = await ctx.readAs(null, 'coding.read-service', {});

  ctx.outside.setFailure('readCursor', null);

  await ctx.connect({ key: 'plum-plum-plum-plum' });
  await ctx.advance(60_000);

  const listed = await ctx.readAs('home', 'coding.list', {});

  expect({ refused, listed }).toMatchObject({
    refused: { service: { keyRefused: 'expired' } },
    listed: { sessions: [{ state: 'running' }] },
  });
});

test('it joins a session that runs already and sends it nothing', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.addSession({ sessionID: 'shed', name: 'Paint the shed' });

  const codingID = await ctx.join('home', 'Paint the shed');
  const listed = await ctx.readAs('home', 'coding.list', {});

  expect({ calls: ctx.outside.calls.map((call) => call.call), listed }).toMatchObject({
    calls: ['list', 'read'],
    listed: { sessions: [{ codingID, how: 'joined', state: 'running' }] },
  });
});

test('it names a joined session as the destination, so a rule can cover it', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.addSession({ sessionID: 'shed', name: 'Paint the shed' });

  const codingID = await ctx.join('home', 'Paint the shed');

  expect(ctx.judged.at(-1)).toStrictEqual({
    operation: 'coding.start',
    destinations: [{ kind: 'coding-session', id: codingID }],
  });
});

test('it refuses to join a session that is followed already', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  const result = await ctx.callAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Keep an eye on it.',
    session: codingID,
  });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'already-followed' } });
});

test('it does not join a session that ended since it was found', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.addSession({ sessionID: 'shed', name: 'Paint the shed' });

  await ctx.readAs('home', 'coding.find-sessions', {});

  ctx.outside.changeSession('shed', { state: 'ended' });

  // The list leaves it out now, so the test names it by the ID that it got.
  const found = await ctx.readLoggedText();

  const codingID =
    /"id":"(?<id>[^"]+)","type":"coding\.session"|"type":"coding\.session","id":"(?<other>[^"]+)"/u.exec(
      found,
    );

  const result = await ctx.callAs('home', 'coding.start', {
    name: 'Paint the shed',
    brief: 'Keep an eye on it.',
    session: codingID?.groups?.['id'] ?? codingID?.groups?.['other'],
  });

  expect(result).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: 'The coding session has ended.' },
  });
});

test('it stops a session that was stopped while its start was out', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.setFailure('start', { kind: 'unknown', reason: 'no answer came' });

  await ctx.sendAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  const codingID = await ctx.readSessionID('Fix the gate');
  const stopped = await ctx.callAs('home', 'coding.stop', { codingID });

  ctx.outside.setFailure('start', null);

  await ctx.advance(600_000);
  await ctx.runWorker('coding.let-go');

  expect({ stopped, sessions: ctx.outside.listSessions() }).toMatchObject({
    stopped: { kind: 'done', value: { state: 'stopping' } },
    sessions: [{ state: 'ended' }],
  });
});

test('it gives the session its brief with each space and line as it was written', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home', { brief: '  Fit the latch.\n' });

  expect(ctx.outside.listSessions()).toMatchObject([{ prompt: '  Fit the latch.\n' }]);
});

test('it starts nothing once you stop the session before the start goes out', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const held = ctx.outside.holdNextReply('readCursor');

  const starting = ctx.callAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  await held.reached;

  const codingID = await ctx.readSessionID('Fix the gate');

  await ctx.readAs(null, 'coding.stop', { codingID });

  held.release();

  await starting;

  expect(ctx.outside.listSessions()).toStrictEqual([]);
});

test('it starts nothing on a machine that you took off while the start waited', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.setFailure('start', { kind: 'key-refused', reason: 'expired' });

  await ctx.sendAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
    target: 'attic/default',
  });

  ctx.outside.setFailure('start', null);

  await ctx.connect({ targets: ['studio/default'] });
  await ctx.advance(60_000);

  expect(ctx.outside.listSessions()).toStrictEqual([]);
});

test('it follows no session whose start lands after you disconnect the service', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const held = ctx.outside.holdNextReply('start');

  const starting = ctx.callAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  await held.reached;

  await ctx.readAs(null, 'coding.disconnect', {});
  await ctx.connect({ url: 'https://other.example' });

  held.release();

  await starting;

  const listed = await ctx.readAs(null, 'coding.list', {});

  expect(listed).toStrictEqual({ sessions: [] });
});

test('it sends no start to a service that you connected after you allowed it', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.setFailure('readCursor', { kind: 'key-refused', reason: 'expired' });

  const starting = ctx.callAs('home', 'coding.start', {
    name: 'Fix the gate',
    brief: 'Make the gate close.',
    repo: { url: 'https://code.example/garden/gate.git', ref: 'main' },
  });

  await ctx.advance(0);
  await ctx.readAs(null, 'coding.disconnect', {});

  ctx.outside.setFailure('readCursor', null);

  await ctx.connect();
  await ctx.advance(60_000);

  await starting;

  const found = await ctx.readAs(null, 'coding.find-sessions', {});
  const listed = await ctx.readAs(null, 'coding.list', {});

  expect({ found, listed }).toStrictEqual({ found: { sessions: [] }, listed: { sessions: [] } });
});
