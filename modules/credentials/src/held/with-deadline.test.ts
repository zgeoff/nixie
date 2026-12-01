import { expect, test } from 'bun:test';
import { createFakeClock } from '@zgeoff/testing/clock';
import { withDeadline } from './with-deadline';

test('it aborts the signal of work still running once the clock passes the deadline', async () => {
  const clock = createFakeClock();

  const running = withDeadline(
    clock,
    1000,
    (signal) =>
      new Promise<string>((resolve) => {
        signal.addEventListener('abort', () => {
          resolve('aborted');
        });
      }),
  );

  clock.advance(1000);

  const outcome = await running;

  expect(outcome).toBe('aborted');
});

test('it leaves no wait pending once the work answers before the deadline', async () => {
  const clock = createFakeClock();

  await withDeadline(clock, 1000, () => Promise.resolve('answered'));

  expect(clock.countPending()).toBe(0);
});

test('it leaves the signal unaborted for work that answers before the deadline', async () => {
  const clock = createFakeClock();

  const signal = await withDeadline(clock, 1000, (given) => Promise.resolve(given));

  clock.advance(1000);

  expect(signal.aborted).toBe(false);
});
