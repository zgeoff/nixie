import { expect, mock, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { registerTestCleanup } from '@zgeoff/testing';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubLock } from '../test-utils/build-stub-lock.ts';
import { buildStubPage } from '../test-utils/build-stub-page.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { waitForStub as waitFor } from '../test-utils/wait-for-stub.ts';
import type { LiveEvent } from '../types.ts';
import { burstQuietMs } from './create-burst-gatherer.ts';
import { createLiveFeed, liveFallbackMs } from './create-live-feed.ts';
import type { ShownPage } from './create-show-sender.ts';
import { streamOpenLimitMs } from './run-live-connection.ts';

function setupTest(isShownFirst = true) {
  const timer = buildStubTimer();
  const streams = buildLiveStreams();

  const invalidate = mock<(eventKind: string | null) => Promise<boolean>>(() =>
    Promise.resolve(true),
  );

  const page = buildStubPage(isShownFirst);
  const onRefused = mock<() => void>();
  const onLocked = mock<() => void>();
  const lock = buildStubLock();
  const shows: ShownPage[] = [];
  const wake = { listeners: new Set<() => void>() };

  const feed = createLiveFeed({
    follow: streams.follow,
    show: (shown) => {
      shows.push(shown);

      return Promise.resolve({});
    },
    lock: lock.lock,
    startTimer: timer.startTimer,
    readers: [
      {
        operation: 'kernel.questions',
        shouldRead: () => true,
        read: (event) => invalidate(event?.eventKind ?? null),
      },
    ],
    onRefused,
    onLocked,
    page: page.view,
    subscribeToWake: (onWake) => {
      wake.listeners.add(onWake);

      return () => {
        wake.listeners.delete(onWake);
      };
    },
  });

  return {
    feed,
    invalidate,
    onRefused,
    onLocked,
    page,
    lock,
    shows,
    streams,
    timer,
    wake: () => {
      for (const listener of wake.listeners) {
        listener();
      }
    },
    holdOpen: () => registerTestCleanup(feed.retain()),
  };
}

test('it opens one stream while a page retains it, and none after the release', async () => {
  const ctx = setupTest();
  const release = ctx.holdOpen();
  const second = ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.streams.countOpen()).toBe(1);
  });

  release();
  second();

  await waitFor(() => {
    expect(ctx.streams.countOpen()).toBe(0);
  });

  expect(ctx.streams.opened.map((stream) => stream.input)).toStrictEqual([{ previews: true }]);
});

test('it reads every watched read again when its first stream opens', async () => {
  const ctx = setupTest();

  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  await waitFor(() => {
    expect(ctx.invalidate.mock.calls).toStrictEqual([[null]]);
  });
});

test('it reads again what watches the kind of an event the stream sent', async () => {
  const ctx = setupTest();

  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'kernel.question-raised' }),
  });

  await waitFor(() => {
    expect(ctx.invalidate).toHaveBeenLastCalledWith('kernel.question-raised');
  });
});

test('it reads nothing again for a routine event, so a view reading nixie never sets off its own read', async () => {
  const ctx = setupTest();

  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({
      seq: 1,
      eventKind: 'kernel.action-settled',
      clear: { routine: true },
    }),
  });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ seq: 2, eventKind: 'kernel.question-raised' }),
  });

  await waitFor(() => {
    expect(ctx.invalidate).toHaveBeenLastCalledWith('kernel.question-raised');
  });

  expect(ctx.invalidate.mock.calls).toStrictEqual([[null], ['kernel.question-raised']]);
});

test('it sends each event to a subscriber, in the order the stream sent them', async () => {
  const ctx = setupTest();
  const received: LiveEvent[] = [];

  registerTestCleanup(
    ctx.feed.subscribe((event) => {
      received.push(event);
    }),
  );

  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  ctx.streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'thread-1', turnID: 'turn-1' },
  });

  ctx.streams.opened[0]?.push({
    kind: 'preview',
    preview: {
      kind: 'text-delta',
      threadID: 'thread-1',
      turnID: 'turn-1',
      messageID: 'msg-1',
      text: 'Tomatoes ',
    },
  });

  await waitFor(() => {
    expect(received).toStrictEqual([
      { kind: 'opened', headSeq: 0, feedID: 'feed-1' },
      {
        kind: 'preview',
        preview: { kind: 'turn-started', threadID: 'thread-1', turnID: 'turn-1' },
      },
      {
        kind: 'preview',
        preview: {
          kind: 'text-delta',
          threadID: 'thread-1',
          turnID: 'turn-1',
          messageID: 'msg-1',
          text: 'Tomatoes ',
        },
      },
    ]);
  });
});

test('it follows again after a wake from the last event it delivered, and reads every watched read again', async () => {
  const ctx = setupTest();

  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });
  ctx.streams.opened[0]?.push({ kind: 'event', event: buildMockWireEvent({ seq: 7 }) });

  await waitFor(() => {
    expect(ctx.invalidate).toHaveBeenCalledTimes(2);
  });

  ctx.wake();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(2);
  });

  ctx.streams.opened[1]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  await waitFor(() => {
    expect(ctx.invalidate).toHaveBeenCalledTimes(3);
  });

  expect(ctx.streams.opened.map((stream) => stream.input)).toStrictEqual([
    { previews: true },
    { afterSeq: 7, previews: true },
  ]);
});

test('it follows again after a wake from the head the stream opened at, when it delivered no event', async () => {
  const ctx = setupTest();

  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 5, feedID: 'feed-1' });

  await waitFor(() => {
    expect(ctx.invalidate).toHaveBeenCalledOnce();
  });

  ctx.wake();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(2);
  });

  expect(ctx.streams.opened.map((stream) => stream.input)).toStrictEqual([
    { previews: true },
    { afterSeq: 5, previews: true },
  ]);
});

test('it reports live updates unavailable after 3 failed attempts, and reads every watched read at once and then each 60 s meanwhile', async () => {
  const ctx = setupTest();

  ctx.streams.refuseNext(new Error('no route to nixie'), 10);
  ctx.holdOpen();

  await ctx.timer.advanceToNext();
  await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(ctx.feed.isAvailable()).toBeFalse();
  });

  ctx.timer.advance(liveFallbackMs);

  expect(ctx.invalidate.mock.calls).toStrictEqual([[null], [null]]);
});

test('it catches the page up through the reads when a stream neither opens nor fails, and trusts the stream once it opens', async () => {
  const ctx = setupTest(false);

  ctx.holdOpen();
  ctx.page.show();

  await waitFor(() => {
    expect(ctx.streams.countOpen()).toBe(1);
  });

  ctx.timer.advance(streamOpenLimitMs - 1);

  const before = { isAvailable: ctx.feed.isAvailable(), late: ctx.feed.collectLateOperations() };

  ctx.timer.advance(1);

  await waitFor(() => {
    expect(ctx.feed.collectLateOperations()).toStrictEqual([]);
  });

  const isAvailableWhileSilent = ctx.feed.isAvailable();

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  await waitFor(() => {
    expect(ctx.feed.isAvailable()).toBeTrue();
  });

  expect({ before, isAvailableWhileSilent, open: ctx.streams.countOpen() }).toStrictEqual({
    before: { isAvailable: true, late: 'all' },
    isAvailableWhileSilent: false,
    open: 1,
  });
});

test('it stops the 60 s reads once a stream opens again', async () => {
  const ctx = setupTest();

  ctx.streams.refuseNext(new Error('no route to nixie'), 3);
  ctx.holdOpen();

  await ctx.timer.advanceToNext();
  await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(ctx.feed.isAvailable()).toBeFalse();
  });

  await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  await waitFor(() => {
    expect(ctx.feed.isAvailable()).toBeTrue();
  });

  ctx.invalidate.mockClear();
  ctx.timer.advance(liveFallbackMs);

  expect(ctx.invalidate).not.toHaveBeenCalled();
});

test('it follows from the head when the log has no event at its cursor', async () => {
  const ctx = setupTest();

  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });
  ctx.streams.opened[0]?.push({ kind: 'event', event: buildMockWireEvent({ seq: 7 }) });

  await waitFor(() => {
    expect(ctx.invalidate).toHaveBeenCalledTimes(2);
  });

  ctx.streams.refuseNext(new ORPCError('NOT_FOUND'), 1);
  ctx.wake();

  await waitFor(() => {
    ctx.timer.advance(1000);

    expect(ctx.streams.opened).toHaveLength(2);
  });

  expect(ctx.streams.opened.map((stream) => stream.input)).toStrictEqual([
    { previews: true },
    { previews: true },
  ]);
});

test('it stops following for good and reports the refusal when the API refuses the session', async () => {
  const ctx = setupTest();

  ctx.streams.refuseNext(new ORPCError('UNAUTHORIZED'), 1);
  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.onRefused).toHaveBeenCalledOnce();
  });

  expect(ctx.timer.countPending()).toBe(0);
});

test('it says that the browser is locked, reads nothing, and follows again later', async () => {
  const ctx = setupTest();

  ctx.streams.refuseNext(new ORPCError('SESSION_LOCKED'), 1);
  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.onLocked).toHaveBeenCalledOnce();
  });

  expect(ctx.invalidate).not.toHaveBeenCalled();

  await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(ctx.streams.countOpen()).toBe(1);
  });
});

test('it opens no stream for a suspended page until it resumes', async () => {
  const ctx = setupTest(false);

  ctx.holdOpen();

  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  const openedHidden = ctx.streams.opened.length;

  ctx.page.show();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  expect({ openedHidden, late: ctx.feed.collectLateOperations() }).toStrictEqual({
    openedHidden: 0,
    late: 'all',
  });
});

test('it ends the stream as the page hides, and follows from the last event once it shows, with no failure counted', async () => {
  const ctx = setupTest();

  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });
  ctx.streams.opened[0]?.push({ kind: 'event', event: buildMockWireEvent({ seq: 7 }) });

  await waitFor(() => {
    expect(ctx.invalidate).toHaveBeenCalledTimes(2);
  });

  ctx.page.hide();

  await waitFor(() => {
    expect(ctx.streams.countOpen()).toBe(0);
  });

  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  const whileHidden = {
    opened: ctx.streams.opened.length,
    timers: ctx.timer.countPending(),
  };

  ctx.page.show();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(2);
  });

  expect({ whileHidden, input: ctx.streams.opened[1]?.input }).toStrictEqual({
    whileHidden: { opened: 1, timers: 0 },
    input: { afterSeq: 7, previews: true },
  });
});

test('it never holds two streams over 20 quick hides and shows', async () => {
  const ctx = setupTest();

  ctx.holdOpen();

  for (let turn = 0; turn < 20; turn += 1) {
    await new Promise((resolve) => {
      setImmediate(resolve);
    });

    ctx.page.hide();
    ctx.page.show();
  }

  await waitFor(() => {
    expect(ctx.streams.opened.length).toBeGreaterThan(5);
    expect(ctx.streams.countOpen()).toBe(1);
  });

  expect(ctx.streams.countMostOpen()).toBe(1);
});

test('it stops the 60 s reads while the page is hidden, and after the next failed attempt reads at once, which catches the page up, and then each 60 s', async () => {
  const ctx = setupTest();

  ctx.streams.refuseNext(new Error('no route to nixie'), 10);
  ctx.holdOpen();

  await ctx.timer.advanceToNext();
  await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(ctx.feed.isAvailable()).toBeFalse();
  });

  ctx.page.hide();
  ctx.timer.advance(liveFallbackMs);

  const readsHidden = ctx.invalidate.mock.calls.length;

  ctx.page.show();

  await waitFor(() => {
    expect(ctx.feed.isAvailable()).toBeFalse();
    expect(ctx.feed.collectLateOperations()).toStrictEqual([]);
  });

  const readsOnReturn = ctx.invalidate.mock.calls.length;

  ctx.timer.advance(liveFallbackMs);

  expect({ readsHidden, readsOnReturn, reads: ctx.invalidate.mock.calls }).toStrictEqual({
    readsHidden: 1,
    readsOnReturn: 2,
    reads: [[null], [null], [null]],
  });
});

test('it catches up from a hide until the stream has opened, and holds each operation only until its own reads have ended', async () => {
  const ctx = setupTest();
  const questions = Promise.withResolvers<boolean>();
  const marks: unknown[] = [];

  ctx.invalidate.mockImplementation(() => questions.promise);

  registerTestCleanup(
    ctx.feed.addReader({
      operation: 'threads.list-waits',
      shouldRead: () => false,
      read: () => Promise.resolve(true),
    }),
  );

  registerTestCleanup(
    ctx.feed.subscribeToLateOperations(() => {
      marks.push(ctx.feed.collectLateOperations());
    }),
  );

  ctx.holdOpen();
  ctx.page.hide();
  ctx.page.show();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(2);
  });

  const beforeOpened = ctx.feed.collectLateOperations();

  ctx.streams.opened.at(-1)?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  await waitFor(() => {
    expect(ctx.feed.collectLateOperations()).toStrictEqual(['kernel.questions']);
  });

  questions.resolve(true);

  await waitFor(() => {
    expect(ctx.feed.collectLateOperations()).toStrictEqual([]);
  });

  expect({ beforeOpened, marks }).toStrictEqual({
    beforeOpened: 'all',
    marks: ['all', ['kernel.questions', 'threads.list-waits'], ['kernel.questions'], []],
  });
});

test.each([
  {
    name: 'the page hides again',
    interrupt: (ctx: ReturnType<typeof setupTest>) => {
      ctx.page.hide();
    },
    late: 'all',
  },
  {
    name: 'an event starts another read of the same operation',
    interrupt: (ctx: ReturnType<typeof setupTest>) => {
      ctx.invalidate.mockImplementation(() => new Promise(() => {}));
      ctx.streams.opened[0]?.push({ kind: 'event', event: buildMockWireEvent() });
    },
    late: ['kernel.questions'],
  },
])('it still catches up after a read that ends once $name', async (row) => {
  const ctx = setupTest(false);
  const first = Promise.withResolvers<boolean>();

  ctx.invalidate.mockImplementation(() => first.promise);
  ctx.holdOpen();
  ctx.page.show();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  await waitFor(() => {
    expect(ctx.invalidate).toHaveBeenCalledOnce();
  });

  row.interrupt(ctx);

  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  first.resolve(true);

  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  expect(ctx.feed.collectLateOperations()).toStrictEqual(row.late);
});

test('it stops trying a failed read again once the page hides', async () => {
  const ctx = setupTest(false);

  ctx.invalidate.mockImplementation(() => Promise.resolve(false));
  ctx.holdOpen();
  ctx.page.show();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  // the next try of the read, and the next call that says what the page shows
  await waitFor(() => {
    expect(ctx.timer.countPending()).toBe(2);
  });

  await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(ctx.timer.countPending()).toBe(2);
  });

  const tries = ctx.invalidate.mock.calls.length;

  ctx.page.hide();

  expect({
    tries,
    timers: ctx.timer.countPending(),
    late: ctx.feed.collectLateOperations(),
  }).toStrictEqual({ tries: 2, timers: 0, late: 'all' });
});

test('it tells nixie what the page shows on each feed it opens, and nothing while the page is hidden', async () => {
  const ctx = setupTest();

  ctx.holdOpen();
  ctx.feed.showThread('beds');

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  const beforeOpened = ctx.shows.length;

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  await waitFor(() => {
    expect(ctx.shows).toHaveLength(1);
  });

  ctx.page.hide();
  ctx.timer.advance(180_000);

  const whileHidden = ctx.shows.length;

  ctx.page.show();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(2);
  });

  ctx.streams.opened[1]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-2' });

  await waitFor(() => {
    expect(ctx.shows).toHaveLength(2);
  });

  expect({ beforeOpened, whileHidden, shows: ctx.shows }).toStrictEqual({
    beforeOpened: 0,
    whileHidden: 1,
    shows: [
      { feedID: 'feed-1', threadID: 'beds' },
      { feedID: 'feed-2', threadID: 'beds' },
    ],
  });
});

test('it tells nixie nothing more once its stream breaks, until the next one opens', async () => {
  const ctx = setupTest();

  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  await waitFor(() => {
    expect(ctx.shows).toHaveLength(1);
  });

  ctx.streams.opened[0]?.fail(new TypeError('Failed to fetch'));

  await waitFor(() => {
    expect(ctx.streams.countOpen()).toBe(0);
  });

  await waitFor(() => {
    ctx.timer.advance(60_000);

    expect(ctx.streams.opened).toHaveLength(2);
  });

  const whileAway = ctx.shows.length;

  ctx.streams.opened[1]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-2' });

  await waitFor(() => {
    expect(ctx.shows).toHaveLength(2);
  });

  expect({ whileAway, feeds: ctx.shows.map((shown) => shown.feedID) }).toStrictEqual({
    whileAway: 1,
    feeds: ['feed-1', 'feed-2'],
  });
});

test('it reads once after the last of a burst of erases, and drops what each one may have taken at once', async () => {
  const ctx = setupTest();
  const dropErased = mock<() => void>();
  const read = mock<(seq: number | null) => Promise<boolean>>(() => Promise.resolve(true));

  ctx.feed.addReader({
    operation: 'files.list',
    shouldRead: () => true,
    dropErased,
    read: (event) => read(event?.seq ?? null),
  });

  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  for (let seq = 1; seq <= 145; seq += 1) {
    ctx.streams.opened[0]?.push({
      kind: 'event',
      event: buildMockWireEvent({ seq, eventKind: 'events.erased' }),
    });
  }

  await waitFor(() => {
    expect(dropErased).toHaveBeenCalledTimes(145);
  });

  const duringBurst = [...read.mock.calls];

  ctx.timer.advance(burstQuietMs);

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ seq: 146, eventKind: 'events.erased' }),
  });

  await waitFor(() => {
    expect(dropErased).toHaveBeenCalledTimes(146);
  });

  ctx.timer.advance(burstQuietMs);

  expect({ duringBurst, reads: read.mock.calls }).toStrictEqual({
    duringBurst: [[null]],
    reads: [[null], [145], [146]],
  });
});

test('it reads once when another event follows an erase, as a forget that ends does', async () => {
  const ctx = setupTest();
  const read = mock<(seq: number | null) => Promise<boolean>>(() => Promise.resolve(true));

  ctx.feed.addReader({
    operation: 'kernel.result',
    shouldRead: () => true,
    dropErased: () => {},
    read: (event) => read(event?.seq ?? null),
  });

  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ seq: 1, eventKind: 'events.erased' }),
  });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ seq: 2, eventKind: 'kernel.action-settled' }),
  });

  await waitFor(() => {
    expect(read).toHaveBeenCalledWith(2);
  });

  ctx.timer.advance(burstQuietMs);

  expect(read.mock.calls).toStrictEqual([[2]]);
});

test('it retries a failed read after an erase on a visible page', async () => {
  const ctx = setupTest();
  const read = mock<() => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValue(true);

  ctx.feed.addReader({
    operation: 'files.list',
    shouldRead: () => true,
    dropErased: () => {},
    read,
  });

  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'events.erased' }),
  });

  await waitFor(() => {
    expect(ctx.feed.collectLateOperations()).toContain('files.list');
  });

  ctx.timer.advance(burstQuietMs);

  await waitFor(() => {
    ctx.timer.advance(1000);

    expect(read).toHaveBeenCalledTimes(2);
  });

  await waitFor(() => {
    expect(ctx.feed.collectLateOperations()).toStrictEqual([]);
  });
});

test('it stays late through an erase that comes while the page catches up, until the read that follows it', async () => {
  const ctx = setupTest(false);
  const reads: PromiseWithResolvers<boolean>[] = [];
  const dropErased = mock<() => void>();

  ctx.feed.addReader({
    operation: 'files.list',
    shouldRead: () => true,
    dropErased,
    read: () => {
      const read = Promise.withResolvers<boolean>();

      reads.push(read);

      return read.promise;
    },
  });

  ctx.holdOpen();
  ctx.page.show();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  await waitFor(() => {
    expect(reads).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ seq: 1, eventKind: 'events.erased' }),
  });

  await waitFor(() => {
    expect(dropErased).toHaveBeenCalledTimes(1);
  });

  // It began before the erase, so it may bring back what the erase took.
  reads[0]?.resolve(true);

  // The other reader catches up with no held read, so only this one can still be late.
  await waitFor(() => {
    expect(ctx.feed.collectLateOperations()).toStrictEqual(['files.list']);
  });

  ctx.timer.advance(burstQuietMs);

  const afterBurst = { reads: reads.length, late: ctx.feed.collectLateOperations() };

  reads[1]?.resolve(true);

  await waitFor(() => {
    expect(ctx.feed.collectLateOperations()).toStrictEqual([]);
  });

  expect(afterBurst).toStrictEqual({ reads: 2, late: ['files.list'] });
});

test('it reads nothing for an erase once the page left the screen', async () => {
  const ctx = setupTest();
  const dropErased = mock<() => void>();
  const read = mock<() => Promise<boolean>>(() => Promise.resolve(true));

  ctx.feed.addReader({ operation: 'files.list', shouldRead: () => true, dropErased, read });
  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'events.erased' }),
  });

  await waitFor(() => {
    expect(dropErased).toHaveBeenCalledTimes(1);
  });

  ctx.page.hide();
  ctx.timer.advance(burstQuietMs);

  expect(read).not.toHaveBeenCalled();
});

test('it keeps reading in a minimized tab and reports the current thread on return without catching up', async () => {
  const ctx = setupTest();
  const signals: AbortSignal[] = [];

  ctx.feed.addReader({
    operation: 'files.list',
    shouldRead: () => true,
    read: (_event, signal) => {
      signals.push(signal);

      return Promise.resolve(true);
    },
  });

  ctx.holdOpen();

  const [stream] = ctx.streams.opened;

  stream?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  await waitFor(() => {
    expect(ctx.timer.countPending()).toBe(1);
    expect(ctx.shows).toHaveLength(1);
  });

  ctx.page.minimize();
  ctx.timer.advance(180_000);
  ctx.feed.showThread('beds');

  stream?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'kernel.question-raised' }),
  });

  await waitFor(() => {
    expect(ctx.invalidate).toHaveBeenLastCalledWith('kernel.question-raised');
  });

  const hidden = { shows: ctx.shows.length, late: ctx.feed.collectLateOperations() };

  ctx.page.show();

  expect({
    hidden,
    streams: ctx.streams.opened.length,
    aborted: signals.map((signal) => signal.aborted),
    shows: ctx.shows,
    late: ctx.feed.collectLateOperations(),
  }).toStrictEqual({
    hidden: { shows: 1, late: [] },
    streams: 1,
    aborted: [false, false],
    shows: [
      { feedID: 'feed-1', threadID: null },
      { feedID: 'feed-1', threadID: 'beds' },
    ],
    late: [],
  });
});

test('it reports no presence for a feed opened in the background when the browser locks before return', async () => {
  const ctx = setupTest();

  ctx.page.minimize();
  ctx.holdOpen();
  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0, feedID: 'feed-1' });

  await waitFor(() => {
    expect(ctx.invalidate).toHaveBeenCalledOnce();
  });

  ctx.lock.update({ kind: 'locked', isOnItsWay: false });
  ctx.page.show();

  expect(ctx.shows).toStrictEqual([]);
});

test.each(['before', 'after'])(
  'it guards a read started %s minimize until it finishes after return',
  async (when) => {
    const ctx = setupTest();

    ctx.holdOpen();

    const [stream] = ctx.streams.opened;

    stream?.push({ kind: 'opened', headSeq: 0, feedID: 'feed' });

    await waitFor(() => {
      expect(ctx.invalidate).toHaveBeenCalledOnce();
    });

    const read = Promise.withResolvers<boolean>();

    ctx.invalidate.mockImplementation(() => read.promise);

    if (when === 'after') {
      ctx.page.minimize();
    }

    stream?.push({
      kind: 'event',
      event: buildMockWireEvent({ eventKind: 'kernel.question-answered' }),
    });

    await waitFor(() => {
      expect(ctx.invalidate).toHaveBeenCalledTimes(2);
    });

    if (when === 'before') {
      ctx.page.minimize();
    }

    ctx.page.show();

    const pending = ctx.feed.collectLateOperations();

    read.resolve(true);

    await waitFor(() => {
      expect(ctx.feed.collectLateOperations()).toStrictEqual([]);
    });

    expect(pending).toStrictEqual(['kernel.questions']);
  },
);

test('it stops reconnecting and polling when a minimized stream breaks and resumes from its cursor on return', async () => {
  const ctx = setupTest();

  ctx.holdOpen();

  const [stream] = ctx.streams.opened;

  stream?.push({ kind: 'opened', headSeq: 12, feedID: 'feed' });

  await waitFor(() => {
    expect(ctx.shows).toHaveLength(1);
  });

  ctx.page.minimize();
  stream?.fail(new Error('offline'));

  await waitFor(() => {
    expect(ctx.streams.countOpen()).toBe(0);
  });

  ctx.timer.advance(12 * liveFallbackMs);

  const hidden = {
    timers: ctx.timer.countPending(),
    streams: ctx.streams.opened.length,
    late: ctx.feed.collectLateOperations(),
  };

  ctx.page.show();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(2);
  });

  expect({ hidden, input: ctx.streams.opened[1]?.input }).toStrictEqual({
    hidden: { timers: 0, streams: 1, late: 'all' },
    input: { afterSeq: 12, previews: true },
  });
});

test('it stops fallback traffic on minimize and retries immediately on return during backoff', async () => {
  const ctx = setupTest();

  ctx.streams.refuseNext(new Error('offline'), 3);
  ctx.holdOpen();

  await ctx.timer.advanceToNext();
  await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(ctx.feed.isAvailable()).toBeFalse();
  });

  ctx.page.minimize();

  const timers = ctx.timer.countPending();

  ctx.page.show();

  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  expect({ timers, open: ctx.streams.countOpen() }).toStrictEqual({ timers: 0, open: 1 });
});

test('it stops a silent background connection without starting fallback reads', async () => {
  const ctx = setupTest();

  ctx.page.minimize();
  ctx.holdOpen();
  ctx.timer.advance(streamOpenLimitMs);

  await waitFor(() => {
    expect(ctx.streams.countOpen()).toBe(0);
  });

  expect({ timers: ctx.timer.countPending(), reads: ctx.invalidate.mock.calls }).toStrictEqual({
    timers: 0,
    reads: [],
  });
});

test('it retries a failed background update only after the user returns', async () => {
  const ctx = setupTest();

  ctx.holdOpen();

  const [stream] = ctx.streams.opened;

  stream?.push({ kind: 'opened', headSeq: 0, feedID: 'feed' });

  await waitFor(() => {
    expect(ctx.shows).toHaveLength(1);
  });

  ctx.page.minimize();
  ctx.invalidate.mockImplementationOnce(() => Promise.resolve(false));

  stream?.push({
    kind: 'event',
    event: buildMockWireEvent({ eventKind: 'kernel.question-answered' }),
  });

  await ctx.timer.advanceToNext();

  await new Promise((resolve) => {
    setImmediate(resolve);
  });

  const hidden = { reads: ctx.invalidate.mock.calls.length, timers: ctx.timer.countPending() };

  ctx.page.show();

  await waitFor(() => {
    expect(ctx.feed.collectLateOperations()).toStrictEqual([]);
  });

  expect({ hidden, reads: ctx.invalidate.mock.calls.length }).toStrictEqual({
    hidden: { reads: 2, timers: 0 },
    reads: 3,
  });
});

test('it reports a connected stream only from open until suspension, failure or release', async () => {
  const ctx = setupTest();
  const changes: boolean[] = [];

  registerTestCleanup(
    ctx.feed.subscribeToConnection(() => {
      changes.push(ctx.feed.isConnected());
    }),
  );

  const release = ctx.holdOpen();

  expect(ctx.feed.isConnected()).toBeFalse();
  expect(ctx.feed.isAvailable()).toBeTrue();
  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 1, feedID: 'one' });

  await waitFor(() => {
    expect(ctx.feed.isConnected()).toBeTrue();
  });

  ctx.page.hide();

  expect(ctx.feed.isConnected()).toBeFalse();
  expect(ctx.feed.isAvailable()).toBeTrue();

  ctx.page.show();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(2);
  });

  expect(ctx.feed.isConnected()).toBeFalse();
  ctx.streams.opened[1]?.push({ kind: 'opened', headSeq: 2, feedID: 'two' });

  await waitFor(() => {
    expect(ctx.feed.isConnected()).toBeTrue();
  });

  ctx.streams.opened[1]?.fail(new Error('lost stream'));

  await waitFor(() => {
    expect(ctx.feed.isConnected()).toBeFalse();
  });

  expect(ctx.feed.isAvailable()).toBeTrue();

  ctx.wake();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(3);
  });

  ctx.streams.opened[2]?.push({ kind: 'opened', headSeq: 3, feedID: 'three' });

  await waitFor(() => {
    expect(ctx.feed.isConnected()).toBeTrue();
  });

  release();

  expect(changes).toStrictEqual([true, false, true, false, true, false]);
});
