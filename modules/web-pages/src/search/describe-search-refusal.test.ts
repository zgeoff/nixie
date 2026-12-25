import { expect, test } from 'bun:test';
import { describeSearchRefusal } from './describe-search-refusal.ts';

test.each([
  [
    { kind: 'no-room', period: 'day', today: '2026-11-03', resetsOn: '2026-11-04' },
    'Web search has stopped until 4 November, because of its allowance for the day. The Spending page says more.',
  ],
  [
    { kind: 'no-room', period: 'month', today: '2026-12-03', resetsOn: '2027-01-01' },
    'Web search has stopped until 1 January 2027, because of its allowance for the month. The Spending page says more.',
  ],
  [
    { kind: 'no-room', period: 'day', today: '2026-11-03', resetsOn: null },
    "Web search has stopped, and a new day won't start it again. The Spending page says why and what to do.",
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
