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
