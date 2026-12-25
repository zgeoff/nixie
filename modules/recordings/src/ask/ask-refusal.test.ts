import { expect, test } from 'bun:test';
import { describeAskRefusal } from './ask-refusal.ts';

test.each([
  [
    { period: 'day', resetsOn: '2026-11-05' },
    'budget reached: recordings.ask-day. Resets at midnight.',
  ],
  [
    { period: 'week', resetsOn: '2026-11-09' },
    'budget reached: recordings.ask-week. Resets on Monday.',
  ],
  [
    { period: 'month', resetsOn: '2026-12-01' },
    'budget reached: recordings.ask-month. Resets on December 1.',
  ],
  [
    { period: 'day', resetsOn: null },
    "The allowance for recordings.ask is too small for this question, or nixie can't read it. It doesn't reset. The Spending page says more.",
  ],
] as const)('it words an allowance with no room for %p', (room, sentence) => {
  expect(describeAskRefusal({ kind: 'no-room', ...room })).toBe(sentence);
});
