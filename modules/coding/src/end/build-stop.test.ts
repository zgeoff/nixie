import { expect, test } from 'bun:test';
import { startCodingHost } from '../test-utils/start-coding-host.ts';

test('it ends a started session in the service, and tells the thread that stopped it nothing', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');
  const stopped = await ctx.readAs('home', 'coding.stop', { codingID });

  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect({ stopped, heard, sessions: ctx.outside.listSessions() }).toMatchObject({
    stopped: { codingID, state: 'ended' },
    heard: [],
    sessions: [{ state: 'ended' }],
  });
});

test('it tells the thread when you stop its session', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  await ctx.readAs(null, 'coding.stop', { codingID });
  await ctx.runWorker('coding.follow');

  const heard = await ctx.readHeard('home');

  expect(heard).toMatchObject([{ value: { what: 'ended' } }]);
});

test('it lets go of a joined session, which keeps running', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.addSession({ sessionID: 'shed', name: 'Paint the shed' });

  const codingID = await ctx.join('home', 'Paint the shed');
  const stopped = await ctx.readAs('home', 'coding.stop', { codingID });

  expect({ stopped, sessions: ctx.outside.listSessions() }).toMatchObject({
    stopped: { state: 'let-go' },
    sessions: [{ state: 'running' }],
  });
});

test('it lists whether nixie still follows a session, let it go or saw it end', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.addSession({ sessionID: 'shed', name: 'Paint the shed' });
  ctx.outside.addSession({ sessionID: 'fence', name: 'Mend the fence' });
  ctx.outside.addSession({ sessionID: 'pond', name: 'Clean the pond' });

  const shed = await ctx.join('home', 'Paint the shed');

  await ctx.join('home', 'Mend the fence');
  await ctx.join('home', 'Clean the pond');
  await ctx.readAs(null, 'coding.stop', { codingID: shed });

  ctx.outside.changeSession('fence', { state: 'ended' });

  await ctx.runWorker('coding.follow');

  const followed = await ctx.readAs(null, 'coding.list', {});
  const over = await ctx.readAs(null, 'coding.list', { ended: true });

  expect({ followed, over }).toMatchObject({
    followed: { sessions: [{ name: 'Clean the pond' }] },
    over: {
      sessions: expect.toIncludeSameMembers([
        expect.objectContaining({ name: 'Paint the shed', state: 'running' }),
        expect.objectContaining({ name: 'Mend the fence', state: 'ended' }),
      ]),
    },
  });
});

test('it lists a session whose start is still out as starting', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const held = ctx.outside.holdNextReply('start');
  const starting = ctx.start('home');

  await held.reached;

  const listed = await ctx.readAs(null, 'coding.list', {});

  held.release();

  await starting;

  expect(listed).toMatchObject({ sessions: [{ state: 'starting' }] });
});

test('it tries a stop again that the service did not take', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  const codingID = await ctx.start('home');

  ctx.outside.setFailure('stop', { kind: 'refused', reason: 'busy', canClear: false });

  await ctx.callAs('home', 'coding.stop', { codingID });

  ctx.outside.setFailure('stop', null);

  await ctx.runWorker('coding.let-go');

  const listed = await ctx.readAs('home', 'coding.list', { ended: true });

  expect(listed).toMatchObject({ sessions: [{ codingID, state: 'ended' }] });
});

test('it can be joined again after nixie let go of it', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();

  ctx.outside.addSession({ sessionID: 'shed', name: 'Paint the shed' });

  const codingID = await ctx.join('home', 'Paint the shed');

  await ctx.readAs('home', 'coding.stop', { codingID });

  const joinedAgain = await ctx.join('home', 'Paint the shed');

  expect(joinedAgain).toBe(codingID);
});

test('it stops listing a waiting session as at work after disconnecting and reconnecting', async () => {
  const ctx = await startCodingHost();

  await ctx.connect();
  await ctx.start('home');

  ctx.outside.changeSession('session-1', { state: 'waiting', question: 'Oak or pine?' });

  await ctx.runWorker('coding.follow');

  const before = await ctx.readAs(null, 'coding.list', {});

  await ctx.readAs(null, 'coding.disconnect', {});
  await ctx.connect();

  const after = await ctx.readAs(null, 'coding.list', {});

  expect({ before, after }).toMatchObject({
    before: { sessions: [{ state: 'waiting' }] },
    after: { sessions: [] },
  });
});
