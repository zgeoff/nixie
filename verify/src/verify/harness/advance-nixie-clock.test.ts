import { expect, test } from 'bun:test';
import { advanceNixieClock } from './advance-nixie-clock.ts';

test('it sends the time to nixie, and keeps it for the next start', () => {
  const sent: number[] = [];

  const running = {
    child: {
      send: (skipMs: number) => {
        sent.push(skipMs);
      },
    },
    skippedMs: 1000,
  };

  advanceNixieClock(running, 60_000);

  expect({ sent, skippedMs: running.skippedMs }).toStrictEqual({
    sent: [60_000],
    skippedMs: 61_000,
  });
});

test('it keeps nothing for the next start when nixie has exited', () => {
  const running = {
    child: {
      send: () => {
        throw new Error('the channel is closed');
      },
    },
    skippedMs: 1000,
  };

  expect(() => {
    advanceNixieClock(running, 60_000);
  }).toThrow();

  expect(running.skippedMs).toBe(1000);
});
