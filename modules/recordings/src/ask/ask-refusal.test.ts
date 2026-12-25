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
    "nixie can't read the allowance for recordings.ask, so it asks nothing. Set the allowance again on the Spending page.",
  ],
] as const)('it words an allowance with no room for %p', (room, sentence) => {
  expect(describeAskRefusal({ kind: 'no-room', ...room })).toBe(sentence);
});
