import { expect, test } from 'bun:test';
import { createFakeClock } from '@zgeoff/testing/clock';
import { readServerClock } from './read-server-clock';

test('it gives the clock that main passes when no crash harness runs the server', () => {
  const clock = createFakeClock({ startMs: 1000 });

  expect(readServerClock({ clock }).now()).toBe(1000);
});

test("it gives the crash harness's clock when a harness runs the server", () => {
  const harnessClock = createFakeClock({ startMs: 2000 });

  expect(readServerClock({ harness: { link: { clock: harnessClock } } }).now()).toBe(2000);
});
