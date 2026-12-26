import { expect, test } from 'bun:test';
import { pickReadWaitMs } from './pick-read-wait-ms.ts';

test.each([
  ['a second after the first failure', { tries: 1, elapsedMs: 200, retryAfterMs: null }, 1000],
  ['two seconds after the next one', { tries: 2, elapsedMs: 1400, retryAfterMs: null }, 2000],
  ['no more after three tries', { tries: 3, elapsedMs: 3600, retryAfterMs: null }, null],
  ['as long as Google asks', { tries: 1, elapsedMs: 0, retryAfterMs: 5000 }, 5000],
  ['no more when Google asks for longer', { tries: 1, elapsedMs: 0, retryAfterMs: 40_000 }, null],
  ['no more once the time is used up', { tries: 1, elapsedMs: 14_500, retryAfterMs: null }, null],
])('it waits %s', (_name, failed, waitMs) => {
  expect(pickReadWaitMs(failed)).toBe(waitMs);
});
