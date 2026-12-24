import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createSessionStandIn } from '../test-utils/create-session-stand-in.ts';
import { createLiveFeeds } from './create-live-feeds.ts';
import { hubKey } from './hub-key.ts';

function setupTest() {
  const clock = createFakeClock({ startMs: 1000 });
  const lines: Readonly<Record<string, unknown>>[] = [];
  const uuids = { made: 0 };
  const sessions = createSessionStandIn();

  sessions.signIn();
  sessions.signIn();

  const log = (event: string, fields?: Readonly<Record<string, unknown>>) => {
    lines.push({ event, ...fields });
  };

  const live = createLiveFeeds({
    clock,
    ids: {
      uuid: () => {
        uuids.made += 1;

        return `feed-${String(uuids.made)}`;
      },
    },
    log,
  });

  const changes = { heard: 0 };

  live.watchers.subscribe(() => {
    changes.heard += 1;
  });

  const hub = live[hubKey];

  return {
    clock,
    lines,
    live,
    changes,
    sessions,
    open: (sessionID: string) => hub.subscribe(true, sessionID),
    show: (feedID: string, threadID: string | null, sessionID = 'session-1') =>
      hub.show({ feedID, sessionID, threadID }, { log, signedIn: sessions }),
  };
}

test('it counts the feeds that show a thread, and leaves out one that shows none or never said', () => {
  const ctx = setupTest();

  ctx.open('session-1');
  ctx.open('session-1');
  ctx.open('session-1');
  ctx.open('session-1');
  ctx.show('feed-1', 'thread-1');
  ctx.show('feed-2', 'thread-1');
  ctx.show('feed-3', null);

  expect(ctx.live.watchers.read('thread-1')).toBe(2);
});

test('it counts a feed for 90 seconds after its page last said what it shows, and tells the watchers', async () => {
  const ctx = setupTest();

  ctx.open('session-1');
  ctx.show('feed-1', 'thread-1');
  ctx.clock.advance(60_000);
  ctx.show('feed-1', 'thread-1');
  ctx.clock.advance(89_999);

  const before = { count: ctx.live.watchers.read('thread-1'), heard: ctx.changes.heard };

  ctx.clock.advance(1);

  await Promise.resolve();

  expect([
    before,
    { count: ctx.live.watchers.read('thread-1'), heard: ctx.changes.heard },
  ]).toStrictEqual([
    { count: 1, heard: 1 },
    { count: 0, heard: 2 },
  ]);
});

test('it stops counting a feed at once when it closes or shows another thread', () => {
  const ctx = setupTest();
  const first = ctx.open('session-1');

  ctx.open('session-1');
  ctx.show('feed-1', 'thread-1');
  ctx.show('feed-2', 'thread-1');
  first.leave();

  const afterClose = ctx.live.watchers.read('thread-1');

  ctx.show('feed-2', 'thread-2');

  expect({
    afterClose,
    afterMove: ctx.live.watchers.read('thread-1'),
    moved: ctx.live.watchers.read('thread-2'),
    waiting: ctx.clock.countPending(),
  }).toStrictEqual({ afterClose: 1, afterMove: 0, moved: 1, waiting: 1 });
});

test('it tells nobody of a change once they unsubscribe', () => {
  const ctx = setupTest();
  const heard: string[] = [];

  const unsubscribe = ctx.live.watchers.subscribe(() => {
    heard.push('change');
  });

  ctx.open('session-1');
  ctx.show('feed-1', 'thread-1');

  unsubscribe();

  ctx.show('feed-1', 'thread-2');

  expect(heard).toStrictEqual(['change']);
});

test("it sends a feature's preview under the feature's name", () => {
  const ctx = setupTest();
  const feed = ctx.open('session-1');

  ctx.live.previewsFor('watering')({ threadID: 'thread-1', value: { bed: 'peas' } });

  expect(feed.take()).toStrictEqual([
    {
      kind: 'preview',
      preview: {
        kind: 'feature',
        name: 'watering',
        threadID: 'thread-1',
        value: { bed: 'peas' },
      },
    },
  ]);
});

test('it sends a preview of 4 KB in all, and drops one a byte larger with a line that holds none of it', () => {
  const ctx = setupTest();
  const feed = ctx.open('session-1');
  const writePreview = ctx.live.previewsFor('watering');

  // The rest of the preview takes 69 bytes as JSON.
  writePreview({ threadID: 'thread-1', value: 'p'.repeat(4027) });
  writePreview({ threadID: 'thread-1', value: 'q'.repeat(4028) });

  expect({ sent: feed.take(), lines: ctx.lines }).toStrictEqual({
    sent: [
      {
        kind: 'preview',
        preview: {
          kind: 'feature',
          name: 'watering',
          threadID: 'thread-1',
          value: 'p'.repeat(4027),
        },
      },
    ],
    lines: [{ event: 'web.preview_dropped', preview: 'watering', bytes: 4097, mostBytes: 4096 }],
  });
});

test('it tells every watcher of a change, and logs the failure of one that throws', () => {
  const ctx = setupTest();
  const heard: string[] = [];

  ctx.live.watchers.subscribe(() => {
    throw new Error('the gate is shut');
  });

  ctx.live.watchers.subscribe(() => {
    heard.push('change');
  });

  ctx.open('session-1');

  const isShown = ctx.show('feed-1', 'thread-1');

  expect({ isShown, heard, lines: ctx.lines }).toStrictEqual({
    isShown: true,
    heard: ['change'],
    lines: [{ event: 'web.watcher_failed', error: 'Error' }],
  });
});

test('it refuses to show a thread on a feed that has ended', () => {
  const ctx = setupTest();

  ctx.open('session-1');
  ctx.live[hubKey].stop();

  const isShown = ctx.show('feed-1', 'thread-1');

  expect({ isShown, lastShownAtMs: ctx.live.readLastShownAtMs() }).toStrictEqual({
    isShown: false,
    lastShownAtMs: null,
  });
});

test.each([
  { title: 'locked', end: 'locked' as const },
  { title: 'signed out', end: 'signed-out' as const },
])('it forgets what a browser showed once it is $title, and not what another one shows', (row) => {
  const ctx = setupTest();
  const phone = ctx.open('session-1');

  ctx.open('session-1');
  ctx.show('feed-1', 'thread-1');
  ctx.show('feed-2', 'thread-1');
  phone.end(row.end);

  const alone = { count: ctx.live.watchers.read('thread-1'), at: ctx.live.readLastShownAtMs() };

  ctx.open('session-2');
  ctx.show('feed-3', 'thread-1', 'session-2');
  phone.end(row.end);

  const withLaptop = {
    count: ctx.live.watchers.read('thread-1'),
    at: ctx.live.readLastShownAtMs(),
  };

  expect({ alone, withLaptop }).toStrictEqual({
    alone: { count: 0, at: null },
    withLaptop: { count: 1, at: 1000 },
  });
});

test('it forgets a page that says it is on screen just after its browser was locked', async () => {
  const ctx = setupTest();
  const feed = ctx.open('session-1');

  // the feed has not heard of the lock yet
  ctx.sessions.lockQuietly('session-1');

  const isShown = ctx.show('feed-1', 'thread-1');

  feed.leave();

  await waitFor(() => {
    expect(ctx.live.readLastShownAtMs()).toBeNull();
  });

  expect(isShown).toBeTrue();
});
