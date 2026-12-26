import { expect, test } from 'bun:test';
import { pickEndTooNearAtMs } from './pick-end-too-near-at-ms.ts';

test.each([
  ['just under a minute before its end', { untilMs: 600_000, windowMs: undefined }, 540_001],
  ['just under its window before its end', { untilMs: 600_000, windowMs: 300_000 }, 300_001],
  ['never, with no end', { untilMs: undefined, windowMs: 300_000 }, null],
])('it finds the end too near %s', (_case, wait, expected) => {
  expect(pickEndTooNearAtMs(wait)).toBe(expected);
});
