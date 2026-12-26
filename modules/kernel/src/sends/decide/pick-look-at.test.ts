import { expect, test } from 'bun:test';
import { pickLookAt } from './pick-look-at.ts';

test.each([
  ['the time the service gave', 9000, 9000],
  ['a whole millisecond for a time with a fraction', 9000.2, 9001],
  ['a second from now for a time that has passed', 0, 2000],
  ['a second from now for no real time', Number.NaN, 2000],
])('it gives %s', (_name, lookAtMs, atMs) => {
  expect(pickLookAt(lookAtMs, 1000)).toBe(atMs);
});
