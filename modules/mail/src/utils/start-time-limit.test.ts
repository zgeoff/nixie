import { expect, test } from 'bun:test';
import { manualClock, waitForQuiet } from '@heynixie/kernel/test-utils';
import { startTimeLimit } from './start-time-limit.ts';

test('it aborts once the limit passes', async () => {
  const clock = manualClock(0);

  using limit = startTimeLimit(clock, 1000, new AbortController().signal);

  clock.advance(999);

  await waitForQuiet();

  const before = limit.signal.aborted;

  clock.advance(1);

  await waitForQuiet();

  expect([before, limit.signal.aborted]).toStrictEqual([false, true]);
});

test('it aborts with the signal it was given', () => {
  const work = new AbortController();

  using limit = startTimeLimit(manualClock(0), 1000, work.signal);

  work.abort();

  expect(limit.signal.aborted).toBe(true);
});

test('it never aborts once the work has ended', async () => {
  const clock = manualClock(0);
  const limit = startTimeLimit(clock, 1000, new AbortController().signal);

  limit[Symbol.dispose]();
  clock.advance(5000);

  await waitForQuiet();

  expect(limit.signal.aborted).toBe(false);
});
