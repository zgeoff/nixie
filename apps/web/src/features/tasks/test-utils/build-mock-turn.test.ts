import { expect, test } from 'bun:test';
import { buildMockTurn } from './build-mock-turn.ts';

test('it builds a turn, with the fields a test names in place of its own', () => {
  const turn = buildMockTurn({ endedAtMs: null, outcome: null });

  expect({ turnID: turn.turnID, endedAtMs: turn.endedAtMs }).toStrictEqual({
    turnID: 'turn-1',
    endedAtMs: null,
  });
});
