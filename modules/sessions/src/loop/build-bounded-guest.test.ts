import { expect, test } from 'bun:test';
import { waitForCondition } from '@heynixie/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildBoundedGuest } from './build-bounded-guest';

function setupTest() {
  const clock = createFakeClock({ startMs: 1_000_000 });
  const events: [string, Readonly<Record<string, string | number>>][] = [];
  const stops = { count: 0 };
  const removals = { count: 0 };

  // the guest, whose own stop runs the given one, behind the bounded stop; the abandon hook runs
  // the given removal
  const bound = (
    stop: () => Promise<void>,
    remove: () => Promise<void> = () => Promise.resolve(),
  ) =>
    buildBoundedGuest(
      {
        send: () => Promise.resolve(),
        frames: { async *[Symbol.asyncIterator]() {} },
        stop: () => {
          stops.count += 1;

          return stop();
        },
      },
      {
        clock,
        log: (event, fields) => {
          events.push([event, fields]);
        },
        onAbandoned: () => {
          removals.count += 1;

          return remove();
        },
      },
    );

  return { clock, events, stops, removals, bound };
}

test("it stops the guest once for every caller, and waits for the guest's own stop", async () => {
  const ctx = setupTest();
  const guest = ctx.bound(() => Promise.resolve());

  await Promise.all([guest.stop(), guest.stop()]);
  await guest.stop();

  expect({
    stops: ctx.stops.count,
    removals: ctx.removals.count,
    events: ctx.events,
  }).toStrictEqual({ stops: 1, removals: 0, events: [] });
});

test('it gives up on a guest whose stop never ends after 5 seconds, logs it and removes what holds the guest once', async () => {
  const ctx = setupTest();
  const guest = ctx.bound(() => new Promise<void>(() => {}));
  const stopped = Promise.all([guest.stop(), guest.stop()]);

  await waitForCondition(() => ctx.clock.countPending() === 1);

  ctx.clock.advance(5000);

  await stopped;

  await guest.stop();

  expect({
    stops: ctx.stops.count,
    removals: ctx.removals.count,
    events: ctx.events,
  }).toStrictEqual({
    stops: 1,
    removals: 1,
    events: [['loop_guest.stop_abandoned', { waitedMs: 5000 }]],
  });
});

test('it ends the stop of an abandoned guest whose removal never ends 5 seconds later, and logs it', async () => {
  const ctx = setupTest();

  const guest = ctx.bound(
    () => new Promise<void>(() => {}),
    () => new Promise<void>(() => {}),
  );

  const stopped = guest.stop();

  await waitForCondition(() => ctx.clock.countPending() === 1);

  ctx.clock.advance(5000);

  await waitForCondition(() => ctx.events.length === 1 && ctx.clock.countPending() === 1);

  ctx.clock.advance(5000);

  await stopped;

  expect(ctx.events).toStrictEqual([
    ['loop_guest.stop_abandoned', { waitedMs: 5000 }],
    ['loop_guest.removal_abandoned', { waitedMs: 5000 }],
  ]);
});

test('it waits for the removal of an abandoned guest before its stop ends', async () => {
  const ctx = setupTest();
  const removal = Promise.withResolvers<void>();

  const guest = ctx.bound(
    () => new Promise<void>(() => {}),
    () => removal.promise,
  );

  const state = { isStopped: false };

  const stopped = (async () => {
    await guest.stop();

    state.isStopped = true;
  })();

  await waitForCondition(() => ctx.clock.countPending() === 1);

  ctx.clock.advance(5000);

  await waitForCondition(() => ctx.removals.count === 1);

  const isStoppedBeforeRemoval = state.isStopped;

  removal.resolve();

  await stopped;

  expect({ isStoppedBeforeRemoval, events: ctx.events }).toStrictEqual({
    isStoppedBeforeRemoval: false,
    events: [['loop_guest.stop_abandoned', { waitedMs: 5000 }]],
  });
});

test('it logs and drops a removal of an abandoned guest that fails', async () => {
  const ctx = setupTest();

  const guest = ctx.bound(
    () => new Promise<void>(() => {}),
    () => Promise.reject(new Error('the sandbox host is down')),
  );

  const stopped = guest.stop();

  await waitForCondition(() => ctx.clock.countPending() === 1);

  ctx.clock.advance(5000);

  await stopped;
  await waitForCondition(() => ctx.events.length === 2);

  expect(ctx.events).toStrictEqual([
    ['loop_guest.stop_abandoned', { waitedMs: 5000 }],
    ['loop_guest.removal_failed', { error: 'the sandbox host is down' }],
  ]);
});

test('it logs and drops a stop of the guest that fails', async () => {
  const ctx = setupTest();
  const guest = ctx.bound(() => Promise.reject(new Error('the sandbox is gone')));

  await guest.stop();

  expect(ctx.events).toStrictEqual([['loop_guest.stop_failed', { error: 'the sandbox is gone' }]]);
});
