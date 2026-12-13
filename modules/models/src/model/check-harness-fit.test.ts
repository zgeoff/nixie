import { expect, test } from 'bun:test';
import { checkHarnessFit } from './check-harness-fit';

test.each([
  ['conversation', 'agent-sdk', { fits: true, missing: [], role: 'conversation' }],
  ['task', 'agent-sdk', { fits: true, missing: [], role: 'task' }],
  ['conversation', 'loop', { fits: true, missing: [], role: 'conversation' }],
  ['task', 'loop', { fits: true, missing: [], role: 'task' }],
  ['call', 'loop', { fits: false, missing: [], role: 'call' }],
] as const)('it checks the %s role on the %s harness', (role, harness, fit) => {
  expect(checkHarnessFit({ harness }, role)).toStrictEqual(fit);
});
