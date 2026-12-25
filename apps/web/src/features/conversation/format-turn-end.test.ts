import { expect, test } from 'bun:test';
import { formatTurnEnd } from './format-turn-end.ts';

test.each([
  ['finished', null],
  ['interrupted', 'You stopped this turn.'],
  ['failed', null],
  ['limit', 'nixie stopped this turn at its limit of model requests. Send a message to go on.'],
] as const)('it describes a %s turn', (outcome, expected) => {
  expect(formatTurnEnd({ turnID: 'turn-1', outcome, calls: [], afterMessageID: null })).toBe(
    expected,
  );
});
