import { expect, test } from 'bun:test';
import { pickStepScope } from './pick-step-scope.ts';

test.each([
  { held: null, runsWhileHeld: undefined, scope: 'any' },
  { held: null, runsWhileHeld: 'user', scope: 'any' },
  { held: { scope: 'all' }, runsWhileHeld: undefined, scope: 'none' },
  { held: { scope: 'all' }, runsWhileHeld: 'user', scope: 'user' },
  { held: { scope: 'all' }, runsWhileHeld: true, scope: 'any' },
  { held: { scope: 'cause' }, runsWhileHeld: undefined, scope: 'none' },
  { held: { scope: 'cause' }, runsWhileHeld: 'user', scope: 'none' },
  { held: { scope: 'cause' }, runsWhileHeld: true, scope: 'none' },
] as const)('it lets $scope start a step under $held with runsWhileHeld $runsWhileHeld', (row) => {
  expect(pickStepScope(row.held, row.runsWhileHeld)).toBe(row.scope);
});
