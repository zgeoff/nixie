import { expect, mock, onTestFinished, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import type { Clock } from '@zgeoff/std';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { buildBrowserClient } from '../client/build-browser-client';
import { createFullSession } from '../test-utils/create-full-session';
import { store } from '../test-utils/mocks/store';
import { sendTestRequest } from '../test-utils/send-test-request';
import { createClientLock } from './create-client-lock';

async function setupTest() {
  const session = await createFullSession();

  const client = buildBrowserClient(sendTestRequest);
  const covers: string[] = [];

  return {
    covers,
    writeIdleUntil: (idleUntilMs: number) =>
      store.sessions.update(session, {
        data(draft) {
          draft.idleMs = 60_000;
          draft.idleUntilMs = idleUntilMs;
        },
      }),
    startLock: (clock: Clock) => {
      const lock = createClientLock({
        clock,
        sessions: client.sessions,
        onCover: () => {
          covers.push('cover');
        },
        onReopen: () => Promise.resolve(),
      });

      const stop = lock.start();

      onTestFinished(stop);

      return { lock, stop };
    },
  };
}

test('it covers the page once the idle time passes on the clock it is given', async () => {
  const ctx = await setupTest();

  const clock = createFakeClock({ startMs: 1_900_000_000_000 });

  await ctx.writeIdleUntil(Date.now() + 60_000);

  const started = ctx.startLock(clock);

  await waitFor(() => {
    expect(started.lock.getSnapshot().phase).toBe('open');
  });

  expect(ctx.covers).toStrictEqual([]);
  expect(clock.readNextDueMs()).toBeWithin(clock.now() + 59_000, clock.now() + 60_001);

  clock.advance(60_001);

  expect(ctx.covers).toStrictEqual(['cover']);
});

test('it keeps the page covered and checks again soon when the idle time has already passed on the clock it is given', async () => {
  const ctx = await setupTest();

  const clock = createFakeClock({ startMs: 1_900_000_000_000 });

  await ctx.writeIdleUntil(Date.now() - 1000);

  const started = ctx.startLock(clock);

  await waitFor(() => {
    expect(clock.countPending()).toBe(1);
  });

  expect({
    phase: started.lock.getSnapshot().phase,
    nextCheckMs: clock.readNextDueMs(),
  }).toStrictEqual({ phase: 'checking', nextCheckMs: 1_900_000_000_100 });
});

test('it covers the page when it comes back online after the idle time passes on the clock it is given', async () => {
  const ctx = await setupTest();

  const fake = createFakeClock({ startMs: 1_900_000_000_000 });
  const wall = { nowMs: 1_900_000_000_000 };

  await ctx.writeIdleUntil(Date.now() + 60_000);

  const started = ctx.startLock({ ...fake, now: () => wall.nowMs });

  await waitFor(() => {
    expect(started.lock.getSnapshot().phase).toBe('open');
  });

  wall.nowMs += 60_001;

  globalThis.dispatchEvent(new Event('online'));

  expect(ctx.covers).toStrictEqual(['cover']);
});

test('it covers the page on a key press after the idle time passes on the clock it is given', async () => {
  const ctx = await setupTest();

  const fake = createFakeClock({ startMs: 1_900_000_000_000 });
  const wall = { nowMs: 1_900_000_000_000 };

  await ctx.writeIdleUntil(Date.now() + 60_000);

  const started = ctx.startLock({ ...fake, now: () => wall.nowMs });

  await waitFor(() => {
    expect(started.lock.getSnapshot().phase).toBe('open');
  });

  // happy-dom has no trusted events, and the lock answers only a press the person made.
  const press = new KeyboardEvent('keydown');

  Object.defineProperty(press, 'isTrusted', { value: true });

  wall.nowMs += 60_001;

  document.dispatchEvent(press);

  expect(ctx.covers).toStrictEqual(['cover']);
});

test('it stops the timer of the clock it is given when it stops', async () => {
  const ctx = await setupTest();

  const clock = createFakeClock({ startMs: 1_900_000_000_000 });

  await ctx.writeIdleUntil(Date.now() + 60_000);

  const started = ctx.startLock(clock);

  await waitFor(() => {
    expect(started.lock.getSnapshot().phase).toBe('open');
  });

  expect(clock.countPending()).toBe(1);

  started.stop();

  expect(clock.countPending()).toBe(0);
});

test('it locks the session when the browser has no storage left', async () => {
  const ctx = await setupTest();

  await store.passkeyRows.create({});

  const started = ctx.startLock(createFakeClock({ startMs: 1_900_000_000_000 }));

  await waitFor(() => {
    expect(started.lock.getSnapshot().phase).toBe('open');
  });

  const setItem = mock(() => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  });

  // happy-dom binds a storage method to its object on first use, so a spy on the prototype can miss
  // the shared storage or stay on it after its restore.
  const fullStorage = Object.defineProperty(new Storage(), 'setItem', { value: setItem });
  const shared = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

  invariant(shared);

  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: fullStorage });

  onTestFinished(() => {
    Object.defineProperty(globalThis, 'localStorage', shared);
  });

  started.lock.lock();

  await waitFor(() => {
    expect(started.lock.getSnapshot().phase).toBe('locked');
  });

  expect(setItem).toHaveBeenCalled();
});
