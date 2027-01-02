import { expect, onTestFinished, test } from 'bun:test';
import { connectionCloseCodes } from '@heynixie/contract';
import { buildStubSockets } from '../../system/test-utils/build-stub-sockets.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { MOVING_RETRY_MS, startLiveDesktop } from './start-live-desktop.ts';
import { buildStubViewer } from './test-utils/build-stub-viewer.ts';
import type { LiveDesktop } from './types.ts';

function setupTest() {
  const sockets = buildStubSockets<'computer.watch'>();
  const timer = buildStubTimer();
  const viewers = buildStubViewer();
  const shown: LiveDesktop[] = [];

  const run = startLiveDesktop(
    {
      openSocket: sockets.openSocket,
      startTimer: timer.startTimer,
      startLastingTimer: timer.startTimer,
      sessionSignal: new AbortController().signal,
    },
    {
      mode: 'control',
      target: document.createElement('div'),
      startViewer: viewers.startViewer,
      onChange: (desktop) => {
        shown.push(desktop);
      },
      onCopy: () => {},
    },
  );

  onTestFinished(run.stop);

  return { sockets, timer, viewers, shown, run };
}

test('it wakes, watches and passes the bytes of the screen both ways', () => {
  const ctx = setupTest();
  const [socket] = ctx.sockets.opened;

  socket?.accept({ connectionID: 'connection-1', actionID: 'action-1' });
  socket?.push(new Uint8Array([7, 8]).buffer);
  ctx.viewers.started[0]?.events.send(new Uint8Array([1]));
  ctx.viewers.started[0]?.events.onShown();

  expect({
    statuses: ctx.shown.map((desktop) => desktop.status),
    connectionID: ctx.shown.at(-1)?.connectionID,
    received: ctx.viewers.started[0]?.received,
    sent: socket?.sent,
  }).toStrictEqual({
    statuses: ['waking', 'watching'],
    connectionID: 'connection-1',
    received: [[7, 8]],
    sent: [new Uint8Array([1])],
  });
});

test('it turns input on for the page that holds the desktop, and off as the hold ends', () => {
  const ctx = setupTest();
  const [socket] = ctx.sockets.opened;

  socket?.accept({ connectionID: 'connection-1', actionID: 'action-1' });
  socket?.push(JSON.stringify({ kind: 'control', holder: 'here' }));
  socket?.push(JSON.stringify({ kind: 'control', holder: 'nobody' }));

  expect({
    inputs: ctx.viewers.started[0]?.inputs,
    holds: ctx.shown.map((desktop) => [desktop.holder, desktop.hasLostHold]),
  }).toStrictEqual({
    inputs: [true, false],
    holds: [
      ['nobody', false],
      ['here', false],
      ['nobody', true],
    ],
  });
});

test('it asks again every 2 seconds while the desktop moves, past a try that failed', () => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.accept({ connectionID: 'connection-1', actionID: 'action-1' });
  ctx.sockets.opened[0]?.push(JSON.stringify({ kind: 'moving' }));
  ctx.sockets.opened[0]?.drop(1000);
  ctx.timer.advance(MOVING_RETRY_MS);
  ctx.sockets.opened[1]?.accept({ connectionID: 'connection-2', actionID: 'action-2' });
  ctx.sockets.opened[1]?.push(JSON.stringify({ kind: 'failed' }));
  ctx.sockets.opened[1]?.drop(1000);
  const before = ctx.shown.at(-1)?.status;

  ctx.timer.advance(MOVING_RETRY_MS);

  expect({
    before,
    opened: ctx.sockets.opened.length,

    // The line keeps still while the page tries again.
    wakings: ctx.shown.filter((shown) => shown.status === 'waking').length,
  }).toStrictEqual({ before: 'moving', opened: 3, wakings: 1 });
});

test('it stops asking for a desktop that moves once the browser locks', () => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.accept({ connectionID: 'connection-1', actionID: 'action-1' });
  ctx.sockets.opened[0]?.push(JSON.stringify({ kind: 'moving' }));
  ctx.sockets.opened[0]?.drop(1000);
  ctx.timer.advance(MOVING_RETRY_MS);
  ctx.sockets.opened[1]?.drop(connectionCloseCodes.locked);
  ctx.timer.advance(MOVING_RETRY_MS);

  expect({
    status: ctx.shown.at(-1)?.status,
    opened: ctx.sockets.opened.length,
  }).toStrictEqual({ status: 'ended', opened: 2 });
});

test('it says why nixie refused the watch, and asks no more', () => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.answer({
    kind: 'denied',
    actionID: 'action-1',
    reason: { text: 'no screens after ten', credits: [] },
  });

  ctx.timer.advance(MOVING_RETRY_MS);

  expect({ shown: ctx.shown, opened: ctx.sockets.opened.length }).toStrictEqual({
    shown: [
      {
        status: 'refused',
        refusal: 'A rule refuses this: no screens after ten. To watch, change it in Rules.',
        holder: 'nobody',
        hasLostHold: false,
        connectionID: null,
      },
    ],
    opened: 1,
  });
});

test('it says why nixie refused the watch of a desktop that moves, and asks no more', () => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.accept({ connectionID: 'connection-1', actionID: 'action-1' });
  ctx.sockets.opened[0]?.push(JSON.stringify({ kind: 'moving' }));
  ctx.sockets.opened[0]?.drop(1000);
  ctx.timer.advance(MOVING_RETRY_MS);

  ctx.sockets.opened[1]?.answer({
    kind: 'refused',
    actionID: 'action-2',
    refusal: { kind: 'no-computer', message: 'This nixie has no computer to watch.' },
    sentence: 'This nixie has no computer to watch.',
  });

  ctx.timer.advance(MOVING_RETRY_MS);

  expect({
    status: ctx.shown.at(-1)?.status,
    refusal: ctx.shown.at(-1)?.refusal,
    opened: ctx.sockets.opened.length,
  }).toStrictEqual({
    status: 'refused',
    refusal: 'This nixie has no computer to watch. Set up a sandbox host to add one.',
    opened: 2,
  });
});

test('it counts a watch that broke before it opened as failed, and says why', () => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.answer({
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the sandbox host is down',
  });

  expect(ctx.shown.map((desktop) => [desktop.status, desktop.refusal])).toStrictEqual([
    ['failed', 'It failed when it ran: the sandbox host is down.'],
  ]);
});

test('it says that the watch failed when the desktop ends before it shows', () => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.accept({ connectionID: 'connection-1', actionID: 'action-1' });
  ctx.sockets.opened[0]?.push(JSON.stringify({ kind: 'failed' }));
  ctx.sockets.opened[0]?.drop(1000);
  ctx.timer.advance(MOVING_RETRY_MS);

  expect({
    statuses: ctx.shown.map((desktop) => desktop.status),
    opened: ctx.sockets.opened.length,
  }).toStrictEqual({ statuses: ['waking', 'failed'], opened: 1 });
});

test('it asks no more for a desktop that moves once the page stops', () => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.accept({ connectionID: 'connection-1', actionID: 'action-1' });
  ctx.sockets.opened[0]?.push(JSON.stringify({ kind: 'moving' }));
  ctx.sockets.opened[0]?.drop(1000);
  ctx.run.stop();
  ctx.timer.advance(MOVING_RETRY_MS);

  expect(ctx.sockets.opened).toHaveLength(1);
});

test('it ends the watch as failed when the bytes come from no desktop', () => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.accept({ connectionID: 'connection-1', actionID: 'action-1' });
  ctx.viewers.started[0]?.events.onBroken();

  expect({
    status: ctx.shown.at(-1)?.status,
    isClosed: ctx.sockets.opened[0]?.isClosed(),
    isStopped: ctx.viewers.started[0]?.isStopped(),
  }).toStrictEqual({ status: 'failed', isClosed: true, isStopped: true });
});

test('it starts a new viewer when the connection opens again, which holds nothing', () => {
  const ctx = setupTest();

  ctx.sockets.opened[0]?.accept({ connectionID: 'connection-1', actionID: 'action-1' });
  ctx.sockets.opened[0]?.push(JSON.stringify({ kind: 'control', holder: 'here' }));
  ctx.sockets.opened[0]?.drop(1006);
  ctx.timer.advance(10_000);
  ctx.sockets.opened[1]?.accept({ connectionID: 'connection-2', actionID: 'action-2' });

  expect({
    stopped: ctx.viewers.started.map((viewer) => viewer.isStopped()),
    last: ctx.shown.at(-1),
  }).toStrictEqual({
    stopped: [true, false],
    last: {
      status: 'waking',
      refusal: null,
      holder: 'nobody',
      hasLostHold: true,
      connectionID: 'connection-2',
    },
  });
});
