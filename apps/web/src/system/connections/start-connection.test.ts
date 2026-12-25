import { expect, onTestFinished, test } from 'bun:test';
import { buildStubSockets } from '../test-utils/build-stub-sockets.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { openLimitMs, startConnection, steadyAfterMs } from './start-connection.ts';
import type { ConnectionChange } from './types.ts';

function setupTest(session = new AbortController()) {
  const opened = { name: 'beds.csv', mediaType: 'text/csv', bytes: 12 };
  const sockets = buildStubSockets<'files.open'>();
  const timer = buildStubTimer();
  const changes: ConnectionChange<'files.open'>[] = [];
  const messages: unknown[] = [];

  const connection = startConnection(
    {
      openSocket: sockets.openSocket,
      startLastingTimer: timer.startTimer,
      sessionSignal: session.signal,
    },
    {
      operation: 'files.open',
      input: { file: 'fle_bean' },
      onChange: (change) => {
        changes.push(change);
      },
      onMessage: (data) => {
        messages.push(data);
      },
    },
  );

  onTestFinished(connection.close);

  return { opened, connection, sockets, timer, session, changes, messages };
}

test('it ends as signed out, and opens nothing again, when the session ends while it waits', () => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.drop(1006);
  ctx.session.abort();
  ctx.timer.advance(60_000);
  globalThis.dispatchEvent(new Event('online'));

  expect({
    changes: ctx.changes,
    opened: ctx.sockets.opened.length,
    timers: ctx.timer.countPending(),
  }).toStrictEqual({
    changes: [{ kind: 'waiting' }, { kind: 'ended', end: { kind: 'signed-out' } }],
    opened: 1,
    timers: 0,
  });
});

test('it opens nothing, and then ends as signed out, when its session was over before it started', () => {
  const session = new AbortController();

  session.abort();

  const ctx = setupTest(session);
  const changesAtStart = [...ctx.changes];

  globalThis.dispatchEvent(new Event('online'));
  ctx.timer.advance(60_000);

  expect({
    changesAtStart,
    changes: ctx.changes,
    opened: ctx.sockets.opened.length,
    timers: ctx.timer.countPending(),
  }).toStrictEqual({
    changesAtStart: [],
    changes: [{ kind: 'ended', end: { kind: 'signed-out' } }],
    opened: 0,
    timers: 0,
  });
});

test('it opens with the value of the operation, then passes on each message of the feature', () => {
  const ctx = setupTest();

  const bytes = new ArrayBuffer(2);

  ctx.sockets.opened[0]?.accept(ctx.opened);
  ctx.sockets.opened[0]?.push('a robin');
  ctx.sockets.opened[0]?.push(bytes);

  expect({ changes: ctx.changes, messages: ctx.messages }).toStrictEqual({
    changes: [{ kind: 'open', value: ctx.opened }],
    messages: ['a robin', bytes],
  });
});

test('it sends only while the connection is open, and says when nothing was sent', () => {
  const ctx = setupTest();
  const [socket] = ctx.sockets.opened;
  const early = ctx.connection.send('too early');

  socket?.accept(ctx.opened);
  const inTime = ctx.connection.send('in time');

  socket?.drop(1006);
  const late = ctx.connection.send('too late');

  expect({ early, inTime, late, sent: socket?.sent }).toStrictEqual({
    early: false,
    inTime: true,
    late: false,
    sent: ['in time'],
  });
});

test.each([1001, 1006, 4408])('it opens again by itself after a close with %i', (code) => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.accept(ctx.opened);
  ctx.sockets.opened[0]?.drop(code);
  ctx.timer.advance(1000);
  ctx.sockets.opened[1]?.accept(ctx.opened);

  expect({ changes: ctx.changes, input: ctx.sockets.opened[1]?.input }).toStrictEqual({
    changes: [
      { kind: 'open', value: ctx.opened },
      { kind: 'waiting' },
      { kind: 'open', value: ctx.opened },
    ],
    input: { file: 'fle_bean' },
  });
});

test('it waits longer after each try that fails', async () => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.drop(1006);

  const first = await ctx.timer.advanceToNext();

  ctx.sockets.opened[1]?.drop(1006);

  const second = await ctx.timer.advanceToNext();

  ctx.sockets.opened[2]?.drop(1006);

  const third = await ctx.timer.advanceToNext();

  expect([first, second, third]).toStrictEqual([1000, 2000, 4000]);
});

test('it waits longer each time nixie closes it soon after it opened, until it stays open', async () => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.accept(ctx.opened);
  ctx.sockets.opened[0]?.drop(4408);

  const first = await ctx.timer.advanceToNext();

  ctx.sockets.opened[1]?.accept(ctx.opened);
  ctx.sockets.opened[1]?.drop(4408);

  const second = await ctx.timer.advanceToNext();

  ctx.sockets.opened[2]?.accept(ctx.opened);
  ctx.sockets.opened[2]?.drop(4408);

  const third = await ctx.timer.advanceToNext();

  ctx.sockets.opened[3]?.accept(ctx.opened);
  ctx.timer.advance(steadyAfterMs);
  ctx.sockets.opened[3]?.drop(4408);

  const afterSteady = await ctx.timer.advanceToNext();

  expect({ first, second, third, afterSteady }).toStrictEqual({
    first: 1000,
    second: 2000,
    third: 4000,
    afterSteady: 1000,
  });
});

test.each([
  [1000, { kind: 'finished' }],
  [1009, { kind: 'failed' }],
  [1011, { kind: 'failed' }],
  [4401, { kind: 'signed-out' }],
  [4423, { kind: 'locked' }],
] as const)('it stays closed after a close with %i, and says why', (code, end) => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.accept(ctx.opened);
  ctx.sockets.opened[0]?.drop(code);
  globalThis.dispatchEvent(new Event('online'));

  expect({
    changes: ctx.changes,
    opened: ctx.sockets.opened.length,
    timers: ctx.timer.countPending(),
  }).toStrictEqual({
    changes: [
      { kind: 'open', value: ctx.opened },
      { kind: 'ended', end },
    ],
    opened: 1,
    timers: 0,
  });
});

test('it ends with the whole result when nixie refuses the operation', () => {
  const ctx = setupTest();

  const result = {
    kind: 'denied',
    actionID: 'action-1',
    reason: { text: 'a rule of yours', credits: [] },
  } as const;

  ctx.sockets.opened[0]?.answer(result);
  ctx.sockets.opened[0]?.drop(4403);

  expect({ changes: ctx.changes, timers: ctx.timer.countPending() }).toStrictEqual({
    changes: [{ kind: 'ended', end: { kind: 'refused', result } }],
    timers: 0,
  });
});

test('it opens again when nixie was stopping as the operation ran', () => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.answer({ kind: 'stopped', hasBegun: false });
  ctx.timer.advance(1000);

  expect({ changes: ctx.changes, opened: ctx.sockets.opened.length }).toStrictEqual({
    changes: [{ kind: 'waiting' }],
    opened: 2,
  });
});

test('it leaves a socket that never answers, and opens another', () => {
  const ctx = setupTest();

  ctx.timer.advance(openLimitMs);
  ctx.timer.advance(1000);

  expect({
    changes: ctx.changes,
    closed: ctx.sockets.opened.map((socket) => socket.isClosed()),
  }).toStrictEqual({ changes: [{ kind: 'waiting' }], closed: [true, false] });
});

test('it opens a new socket at once when the browser comes back online, and hears no more of the old one', () => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.accept(ctx.opened);
  globalThis.dispatchEvent(new Event('online'));
  ctx.sockets.opened[0]?.push('from the old socket');
  ctx.sockets.opened[0]?.drop(1006);
  ctx.sockets.opened[1]?.accept(ctx.opened);

  expect({
    changes: ctx.changes,
    messages: ctx.messages,
    closed: ctx.sockets.opened.map((socket) => socket.isClosed()),
  }).toStrictEqual({
    changes: [
      { kind: 'open', value: ctx.opened },
      { kind: 'waiting' },
      { kind: 'open', value: ctx.opened },
    ],
    messages: [],
    closed: [true, false],
  });
});

test('it tells nothing and opens nothing once the caller closed it while it waited', () => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.drop(1006);
  ctx.connection.close();
  ctx.timer.advance(60_000);
  globalThis.dispatchEvent(new Event('online'));

  expect({
    changes: ctx.changes,
    opened: ctx.sockets.opened.length,
    timers: ctx.timer.countPending(),
  }).toStrictEqual({ changes: [{ kind: 'waiting' }], opened: 1, timers: 0 });
});
