import { expect, test } from 'bun:test';
import { describeSearchRefusal } from './describe-search-refusal.ts';

test.each([
  [
    { kind: 'no-room', period: 'day', resetsOn: '2026-11-04' },
    'budget reached: web.search-day. Resets at midnight.',
  ],
  [
    { kind: 'no-room', period: 'week', resetsOn: '2026-11-09' },
    'budget reached: web.search-week. Resets on Monday.',
  ],
  [
    { kind: 'no-room', period: 'month', resetsOn: '2026-12-01' },
    'budget reached: web.search-month. Resets on December 1.',
  ],
  [
    { kind: 'no-room', period: 'day', resetsOn: null },
    "nixie can't read the allowance of web.search. The Spending page says what to do.",
  ],
  [
    { kind: 'day-used', today: '2026-11-04', startsAgain: '2026-11-05' },
    'Web search has made as many searches as it may today. It works again on 5 November.',
  ],
  [
    { kind: 'refused', detail: 'The key is not valid' },
    'The search provider refused the search. It says: The key is not valid',
  ],
  [{ kind: 'failed', detail: null }, "The search provider couldn't answer."],
] as const)('it words the refusal %p', (refusal, sentence) => {
  expect(describeSearchRefusal(refusal)).toBe(sentence);
});
