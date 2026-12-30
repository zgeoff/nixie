import { expect, test } from 'bun:test';
import { buildMockCallers } from '../test-utils/build-mock-callers.ts';
import { pickCallerRefusal } from './pick-caller-refusal.ts';

test('it gives null when every caller is known', () => {
  expect(pickCallerRefusal({ agents: [], system: [] }, buildMockCallers())).toBeNull();
});

test('it lists the active agents for an unknown ID, and the names for an unknown caller', () => {
  expect(
    pickCallerRefusal({ agents: ['agn_9kx3'], system: ['garden'] }, buildMockCallers()),
  ).toStrictEqual({
    code: 'unknown_caller',
    message:
      'No agent has the ID agn_9kx3. Your agents: Aster (agn_4t9q). No caller is named garden. system takes host.',
    unknownIDs: ['agn_9kx3', 'garden'],
    agents: [{ agentID: 'agn_4t9q', name: 'Aster' }],
  });
});
