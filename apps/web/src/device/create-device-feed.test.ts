import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { buildBrowserClient } from '../client/build-browser-client';
import { buildStubTimer } from '../test-utils/build-stub-timer';
import { createDeviceSession } from '../test-utils/create-device-session';
import { deviceStore } from '../test-utils/mocks/device-store';
import { endMockDeviceStreams, mockLive } from '../test-utils/mocks/mock-live';
import { store } from '../test-utils/mocks/store';
import { sendTestRequest } from '../test-utils/send-test-request';
import { createDeviceFeed } from './create-device-feed';

function setupTest() {
  const timer = buildStubTimer();

  const feed = createDeviceFeed({
    client: buildBrowserClient(sendTestRequest),
    startTimer: timer.startTimer,
  });

  return {
    feed,
    timer,
    retainUntilTestEnds: () => {
      const release = feed.retain();

      onTestFinished(release);
    },
    readResizes: () =>
      deviceStore.resizes.findMany().map((row) => ({
        width: row.width,
        height: row.height,
        pixelRatio: row.pixelRatio,
      })),
  };
}

test('it holds what the device stream sends while a page retains it', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  ctx.retainUntilTestEnds();

  await waitFor(() => {
    expect(ctx.feed.getSnapshot().event).toStrictEqual({
      kind: 'idle',
      scene: [{ kind: 'markdown', text: '# Saturday' }],
    });
  });

  expect(ctx.feed.getSnapshot().connection).toBe('open');
});

test('it keeps one stream open when one page replaces another in the same step', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const releaseFirst = ctx.feed.retain();

  await waitFor(() => {
    expect(ctx.feed.getSnapshot().connection).toBe('open');
  });

  releaseFirst();

  const releaseSecond = ctx.feed.retain();

  onTestFinished(releaseSecond);

  await Promise.resolve();

  expect(mockLive.deviceOpenedCount).toBe(1);
});

test('it closes the stream once no page retains it', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  const release = ctx.feed.retain();

  await waitFor(() => {
    expect(mockLive.deviceOpenCount).toBe(1);
  });

  release();

  await waitFor(() => {
    expect(mockLive.deviceOpenCount).toBe(0);
  });

  expect(ctx.feed.getSnapshot().connection).toBe('connecting');
});

test('it sends the size of the view to the open stream, once it settles', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  ctx.retainUntilTestEnds();

  await waitFor(() => {
    expect(ctx.feed.getSnapshot().connection).toBe('open');
  });

  ctx.feed.setViewPixels({ width: 1000, height: 600, pixelRatio: 2 });
  ctx.feed.setViewPixels({ width: 1100, height: 650, pixelRatio: 2 });
  ctx.timer.advance(250);

  await waitFor(() => {
    expect(ctx.readResizes()).toHaveLength(1);
  });

  expect(ctx.readResizes()).toStrictEqual([{ width: 1100, height: 650, pixelRatio: 2 }]);
});

test('it sends the size of the view once a stream opens with it, because another tab may have set a size', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  ctx.feed.setViewPixels({ width: 1000, height: 600, pixelRatio: 2 });
  ctx.retainUntilTestEnds();

  await waitFor(() => {
    expect(ctx.feed.getSnapshot().connection).toBe('open');
  });

  ctx.timer.advance(250);

  await waitFor(() => {
    expect(ctx.readResizes()).toStrictEqual([{ width: 1000, height: 600, pixelRatio: 2 }]);
  });
});

test('it sends the size of the view again after a reconnect', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  ctx.feed.setViewPixels({ width: 1000, height: 600, pixelRatio: 2 });
  ctx.retainUntilTestEnds();

  await waitFor(() => {
    expect(ctx.feed.getSnapshot().connection).toBe('open');
  });

  ctx.timer.advance(250);

  await waitFor(() => {
    expect(ctx.readResizes()).toHaveLength(1);
  });

  endMockDeviceStreams();

  await waitFor(() => {
    expect(ctx.feed.getSnapshot().connection).toBe('lost');
  });

  await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(ctx.feed.getSnapshot().connection).toBe('open');
  });

  ctx.timer.advance(250);

  await waitFor(() => {
    expect(ctx.readResizes()).toHaveLength(2);
  });
});

test('it drops what the device showed once the session is refused', async () => {
  const ctx = setupTest();

  const session = await createDeviceSession();

  ctx.retainUntilTestEnds();

  await waitFor(() => {
    expect(ctx.feed.getSnapshot().event).not.toBeNull();
  });

  await store.sessions.update(session, {
    data(draft) {
      draft.revokedAt = new Date();
    },
  });

  endMockDeviceStreams();

  await waitFor(() => {
    expect(ctx.feed.getSnapshot().connection).toBe('lost');
  });

  await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(ctx.feed.getSnapshot().connection).toBe('refused');
  });

  expect(ctx.feed.getSnapshot()).toStrictEqual({
    event: null,
    layout: null,
    messages: [],
    notices: [],
    lastMessageID: 0,
    lastNoticeID: 0,
    connection: 'refused',
  });
});

test('it keeps reports across a stream reset until the layout replaces the content', () => {
  const ctx = setupTest();
  const shown = 'by7k8w2m3p';
  const initial = ctx.feed.getSnapshot();
  const first = ctx.feed.markUnsupported(shown);

  ctx.feed.mirror({ ...initial, layout: null });

  const replay = ctx.feed.markUnsupported(shown);

  ctx.feed.mirror({ ...initial, layout: { columns: ['1fr'], rows: ['1fr'], regions: [] } });

  const restored = ctx.feed.markUnsupported(shown);

  expect([first, replay, restored]).toStrictEqual([true, false, true]);
});

test('it shows what another tab mirrors while it holds no stream of its own', () => {
  const ctx = setupTest();

  ctx.feed.mirror({
    event: { kind: 'idle', scene: [{ kind: 'markdown', text: '# Sunday' }] },
    layout: null,
    messages: [],
    notices: [],
    lastMessageID: 0,
    lastNoticeID: 0,
    connection: 'open',
  });

  expect(ctx.feed.getSnapshot()).toStrictEqual({
    event: { kind: 'idle', scene: [{ kind: 'markdown', text: '# Sunday' }] },
    layout: null,
    messages: [],
    notices: [],
    lastMessageID: 0,
    lastNoticeID: 0,
    connection: 'open',
  });
});

test('it drops what the screen showed when another tab mirrors a refusal', () => {
  const ctx = setupTest();

  ctx.feed.mirror({
    event: { kind: 'idle', scene: [{ kind: 'markdown', text: '# Sunday' }] },
    layout: null,
    messages: [],
    notices: [],
    lastMessageID: 0,
    lastNoticeID: 0,
    connection: 'open',
  });

  ctx.feed.mirror({
    event: { kind: 'idle', scene: [{ kind: 'markdown', text: '# Sunday' }] },
    layout: null,
    messages: [],
    notices: [],
    lastMessageID: 0,
    lastNoticeID: 0,
    connection: 'refused',
  });

  expect(ctx.feed.getSnapshot()).toStrictEqual({
    event: null,
    layout: null,
    messages: [],
    notices: [],
    lastMessageID: 0,
    lastNoticeID: 0,
    connection: 'refused',
  });
});

test('it ignores a mirror while it holds a stream of its own', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  ctx.retainUntilTestEnds();

  await waitFor(() => {
    expect(ctx.feed.getSnapshot().connection).toBe('open');
  });

  ctx.feed.mirror({
    event: { kind: 'idle', scene: [{ kind: 'markdown', text: '# Sunday' }] },
    layout: null,
    messages: [],
    notices: [],
    lastMessageID: 0,
    lastNoticeID: 0,
    connection: 'open',
  });

  expect(ctx.feed.getSnapshot().event).toStrictEqual({
    kind: 'idle',
    scene: [{ kind: 'markdown', text: '# Saturday' }],
  });
});

test('it sends the size of its view once another tab mirrors an open stream', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  ctx.feed.setViewPixels({ width: 900, height: 500, pixelRatio: 1 });

  ctx.feed.mirror({
    event: null,
    layout: null,
    messages: [],
    notices: [],
    lastMessageID: 0,
    lastNoticeID: 0,
    connection: 'open',
  });

  ctx.timer.advance(250);

  await waitFor(() => {
    expect(ctx.readResizes()).toStrictEqual([{ width: 900, height: 500, pixelRatio: 1 }]);
  });
});
