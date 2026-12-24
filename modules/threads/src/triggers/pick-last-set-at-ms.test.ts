import { expect, test } from 'bun:test';
import { pickLastSetAtMs } from './pick-last-set-at-ms.ts';

test.each([
  ['a minute before its end', { untilMs: 600_000, windowMs: undefined }, 540_000],
  ['its window before its end', { untilMs: 600_000, windowMs: 300_000 }, 300_000],
  ['never, with no end', { untilMs: undefined, windowMs: 300_000 }, null],
])('it gives %s as the last time to set a wait', (_case, wait, expected) => {
  expect(pickLastSetAtMs(wait)).toBe(expected);
});
