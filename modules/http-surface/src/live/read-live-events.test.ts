import { expect, onTestFinished, test } from 'bun:test';
import type { WirePreview } from '@heynixie/contract';
import { toSettledResult } from '@zgeoff/std';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildEmptyFiles } from '../test-utils/build-empty-files.ts';
import { createCapabilityStandIn } from '../test-utils/create-capability-stand-in.ts';
import { createSessionStandIn } from '../test-utils/create-session-stand-in.ts';
import { createLiveFeeds } from './create-live-feeds.ts';
import { hubKey } from './hub-key.ts';
import { readLiveEvents } from './read-live-events.ts';

function setupTest() {
  const you = createCapabilityStandIn({});

  const controller = new AbortController();

  const streams: AsyncGenerator[] = [];
  const current: { previews: readonly WirePreview[] } = { previews: [] };

  onTestFinished(async () => {
    controller.abort();

    await Promise.all(streams.map((stream) => stream.return(undefined)));
  });

  const clock = createFakeClock({ startMs: 1000 });
  const sessions = createSessionStandIn();
  const live = createLiveFeeds({ clock, ids: { uuid: () => 'feed-1' }, log: () => {} });

  const ports = {
    listOffered: () => Promise.resolve([]),
    openCapability: () => you,
    live,
    signIn: sessions,
    readHeadSeq: you.readHeadSeq,
    readCurrentPreviews: () => Promise.resolve(current.previews),
    clock,
    sessionRecheckMs: 60_000,
    files: buildEmptyFiles(),
    finishSignIn: () => Promise.resolve({ kind: 'refused', reason: 'not-found' } as const),
    connections: [],
    framePages: [],
    origin: null,
    log: () => {},
  };

  const signedIn = sessions.signIn();

  const errors = {
    UNAUTHORIZED: () => new Error('unauthorized'),
    STOPPED: () => new Error('stopped'),
    NOT_FOUND: () => new Error('not found'),
    SESSION_LOCKED: () => new Error('locked'),
  };

  const follow = (afterSeq: number, previews = false) => {
    const stream = readLiveEvents(
      ports,
      live[hubKey],
      {
        session: { ...signedIn, sessionKind: 'app', tokenSource: 'bearer', lock: 'open' },
        afterSeq,
        previews,
        signal: controller.signal,
      },
      errors,
    );

    streams.push(stream);

    return stream;
  };

  return { you, current, live, ports, follow, sessions, signedIn };
}

test('it reads the log no further than the event a slow client takes next', async () => {
  const ctx = setupTest();

  for (const id of ['note-1', 'note-2', 'note-3', 'note-4', 'note-5']) {
    ctx.you.append({ kind: 'example.written', subject: { type: 'example.note', id }, clear: {} });
  }

  const stream = ctx.follow(0);

  const opened = await stream.next();
  const first = await stream.next();
  const second = await stream.next();

  expect({
    taken: [opened, first, second].map((result) =>
      result.done === true ? null : result.value.kind,
    ),
    followed: ctx.you.readFollowedCount(),
  }).toStrictEqual({ taken: ['opened', 'event', 'event'], followed: 2 });
});

test('it tells a stream that opens in the middle of a turn of the turn, then of its wait', async () => {
  const ctx = setupTest();
  const turn = { kind: 'turn-started', threadID: 'thread-1', turnID: 'turn-1' } as const;

  const wait = {
    kind: 'retry-wait',
    threadID: 'thread-1',
    reason: 'overloaded',
    nextAtMs: 30_000,
  } as const;

  ctx.current.previews = [turn, wait];

  const stream = ctx.follow(0, true);

  const opened = await stream.next();
  const first = await stream.next();
  const second = await stream.next();

  expect([opened.value, first.value, second.value]).toStrictEqual([
    { kind: 'opened', headSeq: 0, feedID: 'feed-1' },
    { kind: 'preview', preview: turn },
    { kind: 'preview', preview: wait },
  ]);
});

test('it ends as stopped when a stop closes the store under its first read', async () => {
  const ctx = setupTest();
  const head = Promise.withResolvers<number>();

  ctx.ports.readHeadSeq = () => head.promise;

  const opening = toSettledResult(ctx.follow(0).next());

  ctx.live[hubKey].stop();
  head.reject(new Error('the store is closed'));

  const settled = await opening;

  expect(settled).toStrictEqual({ status: 'rejected', reason: new Error('stopped') });
});

test('it sends no preview that comes between a lock and the moment its wait hears of it', async () => {
  const ctx = setupTest();
  const stream = ctx.follow(0, true);

  await stream.next();

  ctx.sessions.lock(ctx.signedIn.sessionID, 'idle');
  ctx.live.previewsFor('garden')({ threadID: 'thread-1', value: 'watering' });

  const next = await toSettledResult(stream.next());

  expect(next).toStrictEqual({ status: 'rejected', reason: new Error('locked') });
});
