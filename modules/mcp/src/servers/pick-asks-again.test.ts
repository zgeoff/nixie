import { expect, test } from 'bun:test';
import { pickAsksAgain } from './pick-asks-again.ts';

test.each([
  ['nothing for a server with 9 listings in a day', [1, 2, 3, 4, 5, 6, 7, 8, 9], 10, null],
  ['when the first of 10 is a day old', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 11, 86_400_001],
  ['nothing once the first of 10 is a day old', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 86_400_001, null],
  ['nothing for a server that was never listed', [], 5, null],
])('it gives %s', (_name, keptAtMs, nowMs, asksAgainAtMs) => {
  expect(pickAsksAgain({ keptAtMs }, nowMs)).toBe(asksAgainAtMs);
});
