import { expect, test } from 'bun:test';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { buildMockTurn } from '../test-utils/build-mock-turn.ts';
import { readTurnEnd } from './read-turn-end.ts';

test.each([
  ['turn-1', 2000],
  ['turn-2', null],
  ['turn-3', null],
])('it reads the end of %s as %p', async (turnID, endedAtMs) => {
  const stub = buildStubNixie({
    'agent.turns': [
      buildMockTurn({ turnID: 'turn-1', endedAtMs: 2000 }),
      buildMockTurn({ turnID: 'turn-2', endedAtMs: null }),
    ],
  });

  const end = await readTurnEnd(stub.nixie, turnID);

  expect(end).toBe(endedAtMs);
});
