import { expect, mock, test } from 'bun:test';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { createLockTimers } from './create-lock-timers.ts';

function setupTest() {
  const timer = buildStubTimer();
  const watch = { isRunning: true };
  const timers = createLockTimers(timer.startTimer, () => watch.isRunning);

  return { timer, watch, timers, onTimeout: mock<() => void>() };
}

test('it starts a timer again in place of the one of its name', () => {
  const ctx = setupTest();

  ctx.timers.start('look', 1000, ctx.onTimeout);
  ctx.timers.start('look', 5000, ctx.onTimeout);
  ctx.timer.advance(1000);

  expect({
    calls: ctx.onTimeout.mock.calls.length,
    isStarted: ctx.timers.isStarted('look'),
  }).toStrictEqual({ calls: 0, isStarted: true });
});

test('it does nothing at the end of a timer once the lock is no longer watched', () => {
  const ctx = setupTest();

  ctx.timers.start('look', 1000, ctx.onTimeout);

  ctx.watch.isRunning = false;

  ctx.timer.advance(1000);

  expect(ctx.onTimeout).not.toHaveBeenCalled();
});

test('it stops every timer', () => {
  const ctx = setupTest();

  ctx.timers.start('look', 1000, ctx.onTimeout);
  ctx.timers.start('check', 1000, ctx.onTimeout);
  ctx.timers.stopAll();
  ctx.timer.advance(1000);

  expect(ctx.onTimeout).not.toHaveBeenCalled();
});
