import { expect, test } from 'bun:test';
import { formatTurnEnd } from './format-turn-end.ts';

test.each([
  ['finished', null],
  ['interrupted', 'This turn was interrupted.'],
  ['failed', 'This turn failed.'],
  ['limit', 'nixie stopped this turn at its limit of model requests. Send a message to go on.'],
  [null, null],
] as const)('it words a turn that ended as %p', (outcome, expected) => {
  expect(formatTurnEnd(outcome)).toBe(expected);
});
