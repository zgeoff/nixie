import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import { waitWithinLimit } from './wait-within-limit.ts';

function setupTest() {
  return { clock: createFakeClock({ startMs: 1000 }) };
}

test('it returns the value of work that settles before the deadline', async () => {
  const ctx = setupTest();

  const result = await waitWithinLimit(Promise.resolve('turnip'), ctx.clock, 2000);

  expect(result).toStrictEqual({ kind: 'settled', value: 'turnip' });
});

test('it returns the error of work that fails before the deadline', async () => {
  const ctx = setupTest();

  const failure = new Error('the runtime refused');

  const result = await waitWithinLimit(Promise.reject(failure), ctx.clock, 2000);

  expect(result).toStrictEqual({ kind: 'failed', error: failure });
});

test('it times out at the deadline when the work never settles', async () => {
  const ctx = setupTest();
  const waiting = waitWithinLimit(Promise.withResolvers<never>().promise, ctx.clock, 2000);

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(1);
  });

  ctx.clock.advance(1000);

  const result = await waiting;

  expect(result).toStrictEqual({ kind: 'timed-out' });
});

test('it times out at once when the deadline has passed, even for settled work', async () => {
  const ctx = setupTest();

  const result = await waitWithinLimit(Promise.resolve('turnip'), ctx.clock, 1000);

  expect(result).toStrictEqual({ kind: 'timed-out' });
});
