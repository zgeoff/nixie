import { expect, onTestFinished, test } from 'bun:test';
import { waitForCondition } from '@heynixie/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { createLiveActivity } from './create-live-activity';
import type { ActivityTurn } from './read-activity-turn';

function setupTest() {
  const clock = createFakeClock({ startMs: 0 });

  const watchers = new Set<() => void>();

  const requests: AbortSignal[] = [];
  const lines: (string | null | undefined)[] = [];
  const first = Promise.withResolvers<string | null>();
  const work: ActivityTurn = { start: 1, startedAt: 0, latest: 2 };
  let turn: ActivityTurn | null = work;

  const feed = createLiveActivity({
    clock,
    subscribe: (wake) => {
      watchers.add(wake);

      return () => {
        watchers.delete(wake);
      };
    },
    readTurn: () => Promise.resolve(turn),
    generate: (_, _turn, signal) => {
      requests.push(signal);

      return requests.length === 1 ? first.promise : Promise.resolve('Tracing the river…');
    },
  });

  const subscribe = (thread = 'walk') => {
    const leave = feed.subscribe(thread, () => {
      lines.push(feed.read(thread));
    });

    onTestFinished(leave);

    return leave;
  };

  const update = (next: ActivityTurn | null) => {
    turn = next;

    for (const wake of watchers) {
      wake();
    }
  };

  const start = async () => {
    await waitForCondition(() => clock.countPending() === 1);

    clock.advance(6000);

    await waitForCondition(() => requests.length === 1);
  };

  return { clock, first, requests, lines, subscribe, update, work, start, watchers, feed };
}

test('it shares one request across viewers and waits for new work', async () => {
  const ctx = setupTest();

  ctx.subscribe();
  ctx.subscribe();

  await ctx.start();

  ctx.first.resolve('Reading trail notes…');

  await waitForCondition(() => ctx.lines.length === 2);

  ctx.update({ ...ctx.work, latest: 3 });

  await waitForCondition(() => ctx.clock.countPending() === 1);

  ctx.clock.advance(14_999);

  expect(ctx.requests).toHaveLength(1);

  ctx.clock.advance(1);

  await waitForCondition(() => ctx.lines.length === 4);

  expect(ctx.requests).toHaveLength(2);

  expect(ctx.lines).toStrictEqual([
    'Reading trail notes…',
    'Reading trail notes…',
    'Tracing the river…',
    'Tracing the river…',
  ]);
});

test('it cancels when the last viewer leaves and skips the same work on return', async () => {
  const ctx = setupTest();
  const leave = ctx.subscribe();
  const close = ctx.subscribe();

  await ctx.start();

  leave();

  expect(ctx.requests[0]?.aborted).toBe(false);

  close();

  expect(ctx.watchers.size).toBe(0);

  ctx.subscribe();
  ctx.first.resolve('Reading trail notes…');

  await waitForCondition(() => ctx.requests[0]?.aborted === true);

  expect(ctx.requests).toHaveLength(1);
  expect(ctx.lines).toStrictEqual([]);
});

test('it remembers unchanged work after a viewer visits another thread past the refresh interval', async () => {
  const ctx = setupTest();
  const leave = ctx.subscribe();

  await ctx.start();

  leave();

  ctx.clock.advance(16_000);

  const close = ctx.subscribe('route');

  await waitForCondition(() => ctx.lines.length === 1);

  close();

  ctx.subscribe();
  ctx.subscribe('another');

  await waitForCondition(() => ctx.lines.length >= 2);

  expect(ctx.requests).toHaveLength(3);
});

test('it withholds cached text from a new viewer until a forget has been checked', async () => {
  const ctx = setupTest();

  ctx.subscribe();

  await ctx.start();

  ctx.first.resolve('Reading trail notes…');

  await waitForCondition(() => ctx.lines.length === 1);

  ctx.update(null);
  ctx.subscribe();

  const pending = ctx.feed.read('walk');

  await waitForCondition(() => ctx.lines.length === 3);

  expect(pending).toBeUndefined();
  expect(ctx.lines).toStrictEqual(['Reading trail notes…', null, null]);
});

test('it discards a reply that arrives after the turn stops', async () => {
  const ctx = setupTest();

  ctx.subscribe();

  await ctx.start();

  ctx.update(null);

  await waitForCondition(() => ctx.requests[0]?.aborted === true);

  ctx.first.resolve('Reading trail notes…');

  expect(ctx.lines).toStrictEqual([]);
});
