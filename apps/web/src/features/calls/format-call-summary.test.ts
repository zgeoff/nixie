import { expect, test } from 'bun:test';
import { formatCallSummary } from './format-call-summary.ts';

test.each([
  [{ startedBy: 'user', minutes: 1, endedBy: 'you' }, 'You called · 1 minute · You hung up.'],
  [
    { startedBy: 'assistant', minutes: 12, endedBy: 'nixie' },
    'nixie called · 12 minutes · nixie ended the call.',
  ],
  [
    { startedBy: 'assistant', minutes: 0, endedBy: 'missed' },
    'nixie called · The call went unanswered.',
  ],
] as const)('it sums up %j', (call, text) => {
  expect(formatCallSummary(call)).toBe(text);
});
