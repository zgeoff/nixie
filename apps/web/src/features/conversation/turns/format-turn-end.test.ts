import { expect, test } from 'bun:test';
import { formatTurnEnd } from './format-turn-end.ts';

test.each([
  ['finished', null],
  ['interrupted', 'This turn was interrupted.'],
  ['failed', 'This turn failed.'],
  [null, null],
] as const)('it words a turn that ended as %p', (outcome, expected) => {
  expect(formatTurnEnd(outcome)).toBe(expected);
});
