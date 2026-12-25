import { expect, test } from 'bun:test';
import { SendRefusedError } from '../../authoring/send-refused-error.ts';
import { pickFailureWaitMs } from './pick-failure-wait-ms.ts';

test.each([
  ['the first wait after one failure', 1, 60_000],
  ['twice as long after two', 2, 120_000],
  ['four times as long after three', 3, 240_000],
  ['the longest wait after many', 5000, 3_600_000],
])('it waits %s', (_name, failures, waitMs) => {
  const backOff = { first: 60_000, longest: 3_600_000 };

  expect(pickFailureWaitMs(backOff, failures, new Error('no'))).toBe(waitMs);
});

test.each([
  ['the hour that the service named', 1, 3_600_000, 3_600_000],
  ['its own wait when the service named a shorter one', 3, 1000, 240_000],
  ['a day when the service named a year', 1, 31_536_000_000, 86_400_000],
])('it waits %s', (_name, failures, retryAfterMs, waitMs) => {
  const backOff = { first: 60_000, longest: 3_600_000 };

  const busy = new SendRefusedError('busy', { changed: 'nothing', canClear: true, retryAfterMs });

  expect(pickFailureWaitMs(backOff, failures, busy)).toBe(waitMs);
});

test.each([
  ['is no object', 'no'],
  ['names a time that is no number', { retryAfterMs: 'soon' }],
])('it waits its own time after an error that %s', (_name, error) => {
  expect(pickFailureWaitMs({ first: 60_000, longest: 3_600_000 }, 1, error)).toBe(60_000);
});
