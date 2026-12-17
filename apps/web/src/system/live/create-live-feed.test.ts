import { expect, mock, onTestFinished, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { waitFor } from '@zgeoff/testing';
import { buildLiveStreams } from '../test-utils/build-live-streams.ts';
import { buildMockWireEvent } from '../test-utils/build-mock-wire-event.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import type { LiveEvent } from '../types.ts';
import { createLiveFeed, liveFallbackMs } from './create-live-feed.ts';

function setupTest() {
  const timer = buildStubTimer();
  const streams = buildLiveStreams();
  const invalidate = mock<(eventKind: string | null) => void>();
  const onRefused = mock<() => void>();
  const wake = { listeners: new Set<() => void>() };

  const feed = createLiveFeed({
    follow: streams.follow,
    startTimer: timer.startTimer,
    invalidate,
    onRefused,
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
    streams,
    timer,
    wake: () => {
      for (const listener of wake.listeners) {
        listener();
      }
    },
    holdOpen: () => {
      const release = feed.retain();

      onTestFinished(release);

      return release;
    },
  };
}

test('it opens one stream while a page retains it, and none after the release', async () => {
  const ctx = setupTest();
  const release = ctx.feed.retain();
  const second = ctx.feed.retain();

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

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0 });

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

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0 });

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

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0 });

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

  onTestFinished(
    ctx.feed.subscribe((event) => {
      received.push(event);
    }),
  );

  ctx.holdOpen();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(1);
  });

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0 });

  ctx.streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'turn-started', threadID: 'thread-1', turnID: 'turn-1' },
  });

  ctx.streams.opened[0]?.push({
    kind: 'preview',
    preview: { kind: 'text-delta', threadID: 'thread-1', turnID: 'turn-1', text: 'Tomatoes ' },
  });

  await waitFor(() => {
    expect(received).toStrictEqual([
      { kind: 'opened', headSeq: 0 },
      {
        kind: 'preview',
        preview: { kind: 'turn-started', threadID: 'thread-1', turnID: 'turn-1' },
      },
      {
        kind: 'preview',
        preview: { kind: 'text-delta', threadID: 'thread-1', turnID: 'turn-1', text: 'Tomatoes ' },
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

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0 });
  ctx.streams.opened[0]?.push({ kind: 'event', event: buildMockWireEvent({ seq: 7 }) });

  await waitFor(() => {
    expect(ctx.invalidate).toHaveBeenCalledTimes(2);
  });

  ctx.wake();

  await waitFor(() => {
    expect(ctx.streams.opened).toHaveLength(2);
  });

  ctx.streams.opened[1]?.push({ kind: 'opened', headSeq: 0 });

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

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 5 });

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

test('it reports live updates unavailable after 3 failed attempts, and reads every watched read each 60 s meanwhile', async () => {
  const ctx = setupTest();

  ctx.streams.refuseNext(new Error('no route to nixie'), 10);
  ctx.holdOpen();

  await ctx.timer.advanceToNext();
  await ctx.timer.advanceToNext();

  await waitFor(() => {
    expect(ctx.feed.isAvailable()).toBeFalse();
  });

  ctx.timer.advance(liveFallbackMs);

  expect(ctx.invalidate.mock.calls).toStrictEqual([[null]]);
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

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0 });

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

  ctx.streams.opened[0]?.push({ kind: 'opened', headSeq: 0 });
  ctx.streams.opened[0]?.push({ kind: 'event', event: buildMockWireEvent({ seq: 7 }) });

  await waitFor(() => {
    expect(ctx.invalidate).toHaveBeenCalledTimes(2);
  });

  ctx.streams.refuseNext(new ORPCError('NOT_FOUND'), 1);
  ctx.wake();

  await ctx.timer.advanceToNext();

  await waitFor(() => {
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
