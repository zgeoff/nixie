import { expect, test } from 'bun:test';
import { manualClock } from './manual-clock.ts';

test('#advance wakes a sleeper whose time has come and leaves a later one asleep', async () => {
  const clock = manualClock(1000);

  const signal = new AbortController().signal;

  const woken: string[] = [];

  const soon = (async () => {
    await clock.sleep(500, signal);

    woken.push('soon');
  })();

  void (async () => {
    await clock.sleep(5000, signal);

    woken.push('later');
  })();

  clock.advance(500);

  await soon;

  expect({ nowMs: clock.now(), woken }).toStrictEqual({ nowMs: 1500, woken: ['soon'] });
});

test('#sleep resolves early on abort', async () => {
  const clock = manualClock(0);

  const abort = new AbortController();

  const sleeping = clock.sleep(60_000, abort.signal);

  abort.abort();

  await expect(sleeping).resolves.toBeUndefined();
});

test('#advance refuses a negative duration', () => {
  expect(() => {
    manualClock(0).advance(-1);
  }).toThrow(RangeError);
});
