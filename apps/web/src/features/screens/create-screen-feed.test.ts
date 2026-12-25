import { expect, onTestFinished, test } from 'bun:test';
import type { PageMessage, Scene, ScreenMessage } from '@heynixie/screen-page';
import { pageMessage } from '@heynixie/screen-page';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildStubSockets } from '../../system/test-utils/build-stub-sockets.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { createScreenFeed } from './create-screen-feed.ts';
import { buildMockScene } from './test-utils/build-mock-scene.ts';
import type { AreaSize } from './types.ts';

function setupTest() {
  const sockets = buildStubSockets<'screens.view'>();
  const timer = buildStubTimer();
  const ended = { signedOut: 0 };

  const feed = createScreenFeed(
    {
      openSocket: sockets.openSocket,
      startLastingTimer: timer.startTimer,
      sessionSignal: new AbortController().signal,
    },
    {
      onSignedOut: () => {
        ended.signedOut += 1;
      },
    },
  );

  onTestFinished(feed.start());

  const getSocket = () => {
    const socket = sockets.opened.at(-1);

    invariant(socket !== undefined, 'the page opened a socket');

    return socket;
  };

  const pushAll = (...messages: readonly ScreenMessage[]): void => {
    for (const message of messages) {
      getSocket().push(JSON.stringify(message));
    }
  };

  const size: AreaSize = {
    width: 1280,
    height: 800,
    pixelRatio: 2,
    theme: 'dark',
    zone: 'UTC',
  };

  return {
    feed,
    sockets,
    timer,
    ended,
    getSocket,
    pushAll,
    size,
    open: () => {
      getSocket().accept({ screenID: 'scn_hall' });
    },
    pushScene: (scene: Scene) => {
      pushAll({ kind: 'scene', scene });
    },

    // What nixie was sent on the newest socket.
    listAllSent: (): readonly PageMessage[] =>
      getSocket().sent.map((text) => pageMessage.parse(JSON.parse(String(text)))),

    // The same, without the reports of open pages.
    listSent: (): readonly PageMessage[] =>
      getSocket()
        .sent.map((text) => pageMessage.parse(JSON.parse(String(text))))
        .filter((message) => message.kind !== 'views'),
  };
}

test('it holds the newest scene, and keeps it while the connection is away', () => {
  const ctx = setupTest();

  ctx.open();
  ctx.pushScene(buildMockScene({ name: 'Hall' }));
  ctx.pushScene(buildMockScene({ name: 'Porch' }));
  ctx.getSocket().drop(1006);

  expect(ctx.feed.readState()).toStrictEqual({
    connection: 'connecting',
    scene: buildMockScene({ name: 'Porch' }),
  });
});

test('it sends the size of what draws the screen, and that of the window once nothing does', () => {
  const ctx = setupTest();
  const window = { ...ctx.size, width: 1920 };

  ctx.feed.setWindowSize(window);
  ctx.open();
  ctx.feed.setDrawnSize(ctx.size);
  ctx.feed.setWindowSize({ ...window, height: 900 });
  ctx.feed.setDrawnSize(null);

  expect(ctx.listSent()).toStrictEqual([
    { kind: 'size', ...window, isDrawn: false },
    { kind: 'size', ...ctx.size, isDrawn: true },
    { kind: 'size', ...window, height: 900, isDrawn: false },
  ]);
});

test('it tells nixie its size and its open pages again after a drop', async () => {
  const ctx = setupTest();

  ctx.open();
  ctx.feed.setDrawnSize(ctx.size);
  ctx.feed.setView('view-1', { shownID: 'shown-1', inputKey: 'key-1', handlers: ['onMessage'] });
  ctx.getSocket().drop(1006);

  await ctx.timer.advanceToNext();

  ctx.open();

  expect(ctx.listAllSent()).toStrictEqual([
    { kind: 'size', ...ctx.size, isDrawn: true },
    {
      kind: 'views',
      views: [{ viewID: 'view-1', shownID: 'shown-1', inputKey: 'key-1', handlers: ['onMessage'] }],
    },
  ]);
});

test('it names the revision of the page that failed, and cuts a long message', () => {
  const ctx = setupTest();

  ctx.open();
  ctx.feed.reportError({ shownID: 'shown-1', revision: 3 }, 'e'.repeat(1200));

  expect(ctx.listSent()).toStrictEqual([
    { kind: 'error', shownID: 'shown-1', revision: 3, message: 'e'.repeat(1000) },
  ]);
});

test('it puts the parts of a reply together, and asks again when the connection dropped first', async () => {
  const ctx = setupTest();

  ctx.open();

  const answer = ctx.feed.readData('shown-1', 'https://tides.example/a');
  const findRead = () => ctx.listSent().find((message) => message.kind === 'read-data');
  const first = findRead();

  invariant(first !== undefined, 'the page asked');

  ctx.pushAll({ kind: 'data', readID: first.readID, part: 'lo', end: null });
  ctx.getSocket().drop(1006);

  await ctx.timer.advanceToNext();

  ctx.open();

  const second = findRead();

  invariant(second !== undefined, 'the page asked again');

  ctx.pushAll(
    { kind: 'data', readID: second.readID, part: 'high', end: null },
    {
      kind: 'data',
      readID: second.readID,
      part: ' tide',
      end: {
        kind: 'whole',
        status: 200,
        type: 'text/plain',
        fetchedAt: '2030-01-01T00:00:00.000Z',
      },
    },
  );

  const reply = await answer;

  expect(reply).toStrictEqual({
    kind: 'whole',
    status: 200,
    type: 'text/plain',
    body: 'high tide',
    fetchedAt: '2030-01-01T00:00:00.000Z',
  });
});

test('it drops what the screen showed when nixie refuses it', () => {
  const ctx = setupTest();

  ctx.open();
  ctx.pushScene(buildMockScene());
  ctx.getSocket().drop(1006);
  ctx.timer.advance(60_000);
  ctx.getSocket().answer({ kind: 'unreachable', operation: 'screens.view' });

  expect(ctx.feed.readState()).toStrictEqual({ connection: 'refused', scene: null });
});

test('it keeps what the screen showed and connects again when nixie failed to open it', async () => {
  const ctx = setupTest();
  const scene = buildMockScene();

  ctx.open();
  ctx.pushScene(scene);
  ctx.getSocket().drop(1006);
  ctx.timer.advance(60_000);
  ctx.getSocket().answer({ kind: 'failed', actionID: 'act-1', reason: 'the store was busy' });

  const opened = ctx.sockets.opened.length;

  ctx.timer.advance(5000);

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(opened + 1);
  });

  expect(ctx.feed.readState()).toStrictEqual({ connection: 'connecting', scene });
});

test('it says that the session ended', () => {
  const ctx = setupTest();

  ctx.open();
  ctx.getSocket().drop(4401);

  expect(ctx.ended.signedOut).toBe(1);
});

test('it connects again to a nixie that closed the connection', async () => {
  const ctx = setupTest();

  ctx.open();
  ctx.getSocket().drop(1000);
  ctx.timer.advance(5000);

  await waitFor(() => {
    expect(ctx.sockets.opened).toHaveLength(2);
  });

  expect(ctx.feed.readState().connection).toBe('connecting');
});

test('it passes a notice on to whoever listens, and ignores what it does not know', () => {
  const ctx = setupTest();
  const heard: unknown[] = [];

  const stop = ctx.feed.subscribeToNotices((notice) => {
    heard.push(notice);
  });

  onTestFinished(stop);

  ctx.open();
  ctx.getSocket().push(JSON.stringify({ kind: 'balloons' }));
  ctx.pushAll({ kind: 'message', shownID: 'shown-1', data: 'flash' });

  expect(heard).toStrictEqual([{ kind: 'message', shownID: 'shown-1', data: 'flash' }]);
});
