import { expect, test } from 'bun:test';
import { checkHarnessFit } from './check-harness-fit';

test.each([
  ['conversation', 'agent-sdk', { fits: true, missing: [], role: 'conversation' }],
  ['task', 'codex', { fits: true, missing: [], role: 'task' }],
  ['checker', 'codex', { fits: false, missing: ['structured-output'], role: 'checker' }],
  [
    'conversation',
    'codex',
    {
      fits: false,
      missing: ['resume', 'resume-at-entry', 'live-messages', 'summarize', 'context-window'],
      role: 'conversation',
    },
  ],
  ['conversation', 'loop', { fits: true, missing: [], role: 'conversation' }],
  ['task', 'loop', { fits: true, missing: [], role: 'task' }],
  ['checker', 'loop', { fits: false, missing: [], role: 'checker' }],
  ['call', 'loop', { fits: false, missing: [], role: 'call' }],
] as const)('it checks the %s role on the %s harness', (role, harness, fit) => {
  expect(checkHarnessFit({ harness }, role)).toStrictEqual(fit);
});
