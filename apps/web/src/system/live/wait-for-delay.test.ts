import { expect, test } from 'bun:test';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import { waitForDelay } from './wait-for-delay.ts';

test('it leaves no listener on the signal once the delay has passed', async () => {
  const timer = buildStubTimer();

  const controller = new AbortController();

  const stops: string[] = [];

  const waited = waitForDelay(
    1000,
    (onTimer, delayMs) => {
      timer.startTimer(onTimer, delayMs);

      return () => {
        stops.push('stopped');
      };
    },
    controller.signal,
  );

  timer.advance(1000);

  await waited;

  controller.abort();

  expect(stops).toStrictEqual([]);
});
