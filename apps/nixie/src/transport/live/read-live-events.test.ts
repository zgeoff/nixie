import { expect, onTestFinished, test } from 'bun:test';
import type { WirePreview } from '@heynixie/contract';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createCapabilityStandIn } from '../test-utils/create-capability-stand-in.ts';
import { createSessionStandIn } from '../test-utils/create-session-stand-in.ts';
import { createLiveHub } from './create-live-hub.ts';
import { readLiveEvents } from './read-live-events.ts';

function setupTest() {
  const you = createCapabilityStandIn({});

  const controller = new AbortController();

  const streams: AsyncGenerator[] = [];
  const retry: { wait: WirePreview | null } = { wait: null };

  onTestFinished(async () => {
    controller.abort();

    await Promise.all(streams.map((stream) => stream.return(undefined)));
  });

  const ports = {
    you,
    youOn: () => you,
    actor: { id: 'actor-you', label: 'you' },
    sessions: createSessionStandIn(),
    readHeadSeq: you.readHeadSeq,
    readRetryWait: () => Promise.resolve(retry.wait),
    verifyPresence: null,
    clock: createFakeClock({ startMs: 1000 }),
    sessionRecheckMs: 60_000,
    files: null,
    printFailure: () => {},
  };

  const errors = {
    UNAUTHORIZED: () => new Error('unauthorized'),
    STOPPED: () => new Error('stopped'),
    NOT_FOUND: () => new Error('not found'),
  };

  const follow = (afterSeq: number, previews = false) => {
    const stream = readLiveEvents(
      ports,
      createLiveHub(),
      {
        caller: { sessionID: 'session-1', tokenSource: 'bearer', token: 'token-1' },
        afterSeq,
        previews,
        signal: controller.signal,
      },
      errors,
    );

    streams.push(stream);

    return stream;
  };

  return { you, retry, follow };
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

test('it tells a stream that opens while a turn waits for its model of the wait', async () => {
  const ctx = setupTest();

  const wait = {
    kind: 'retry-wait',
    threadID: 'thread-1',
    reason: 'overloaded',
    nextAtMs: 30_000,
  } as const;

  ctx.retry.wait = wait;

  const stream = ctx.follow(0, true);

  const opened = await stream.next();
  const next = await stream.next();

  expect([opened.value, next.value]).toStrictEqual([
    { kind: 'opened', headSeq: 0 },
    { kind: 'preview', preview: wait },
  ]);
});
