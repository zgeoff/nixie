import { expect, spyOn, test } from 'bun:test';
import { registerTestCleanup } from '@zgeoff/testing';
import { manualClock } from './manual-clock.ts';
import { openManualClock } from './open-manual-clock.ts';
import { waitForQuiet } from './wait-for-quiet.ts';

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

test('it discards pending and later waits without waking them when the clock is disposed', async () => {
  using opened = openManualClock(0);

  const caller = new AbortController();

  const removeListener = spyOn(caller.signal, 'removeEventListener');
  const woken: string[] = [];

  registerTestCleanup(() => removeListener.mockRestore());

  void (async () => {
    await opened.clock.sleep(60_000, caller.signal);

    woken.push('pending');
  })();

  opened[Symbol.dispose]();
  opened[Symbol.dispose]();

  void (async () => {
    await opened.clock.sleep(60_000, caller.signal);

    woken.push('later');
  })();

  caller.abort();

  await waitForQuiet();

  expect({
    nowMs: opened.clock.now(),
    removed: removeListener.mock.calls.map(([type]) => type),
    woken,
  }).toStrictEqual({ nowMs: 0, removed: ['abort'], woken: [] });
});

test('#advance refuses a negative duration', () => {
  expect(() => {
    manualClock(0).advance(-1);
  }).toThrow(RangeError);
});

test('#setBack moves the time back, and leaves a sleeper to sleep as long as it asked to', async () => {
  const clock = manualClock(10_000);
  const sleeping = clock.sleep(500, new AbortController().signal);

  clock.setBack(4000);
  clock.advance(500);

  await sleeping;

  expect(clock.now()).toBe(6500);
});

test('#setBack refuses a negative duration', () => {
  expect(() => {
    manualClock(0).setBack(-1);
  }).toThrow(RangeError);
});
