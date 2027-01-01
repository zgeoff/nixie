import { expect, spyOn, test } from 'bun:test';
import { registerTestCleanup } from '@zgeoff/testing';
import { openManualClock } from './open-manual-clock.ts';
import { waitForQuiet } from './wait-for-quiet.ts';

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
