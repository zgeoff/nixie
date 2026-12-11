import { expect, test } from 'bun:test';
import { waitForCondition } from '@heynixie/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildBoundedGuest } from './build-bounded-guest';

function setupTest() {
  const clock = createFakeClock({ startMs: 1_000_000 });
  const events: [string, Readonly<Record<string, string | number>>][] = [];
  const stops = { count: 0 };
  const abandons = { count: 0 };

  // the guest, whose own stop runs the given one, behind the bounded stop
  const bound = (stop: () => Promise<void>) =>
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
          abandons.count += 1;
        },
      },
    );

  return { clock, events, stops, abandons, bound };
}

test("it stops the guest once for every caller, and waits for the guest's own stop", async () => {
  const ctx = setupTest();
  const guest = ctx.bound(() => Promise.resolve());

  await Promise.all([guest.stop(), guest.stop()]);
  await guest.stop();

  expect({
    stops: ctx.stops.count,
    abandons: ctx.abandons.count,
    events: ctx.events,
  }).toStrictEqual({ stops: 1, abandons: 0, events: [] });
});

test('it gives up on a guest whose stop never ends after 5 seconds, logs it and abandons what holds the guest once', async () => {
  const ctx = setupTest();
  const guest = ctx.bound(() => new Promise<void>(() => {}));
  const stopped = Promise.all([guest.stop(), guest.stop()]);

  await waitForCondition(() => ctx.clock.countPending() === 1);

  ctx.clock.advance(5000);

  await stopped;

  await guest.stop();

  expect({
    stops: ctx.stops.count,
    abandons: ctx.abandons.count,
    events: ctx.events,
    pending: ctx.clock.countPending(),
  }).toStrictEqual({
    stops: 1,
    abandons: 1,
    events: [['loop_guest.stop_abandoned', { waitedMs: 5000 }]],
    pending: 0,
  });
});

test('it logs a stop of the guest that fails, and abandons what holds the guest once', async () => {
  const ctx = setupTest();
  const guest = ctx.bound(() => Promise.reject(new Error('the sandbox is gone')));

  await guest.stop();
  await guest.stop();

  expect({ abandons: ctx.abandons.count, events: ctx.events }).toStrictEqual({
    abandons: 1,
    events: [['loop_guest.stop_failed', { error: 'the sandbox is gone' }]],
  });
});
