import { expect, test } from 'bun:test';
import { describeSearchRefusal } from './describe-search-refusal.ts';

test.each([
  [
    { kind: 'no-room', period: 'day', resetsOn: '2026-11-04' },
    "Web search has used today's allowance. It works again on 4 November.",
  ],
  [
    { kind: 'no-room', period: 'month', resetsOn: '2026-12-01' },
    'Web search has used its allowance for the month. It works again on 1 December.',
  ],
  [
    { kind: 'no-room', period: 'day', resetsOn: null },
    "Web search has stopped, and a new day won't start it again. The Spending page says why and what to do.",
  ],
  [
    { kind: 'day-used', startsAgain: '2026-11-05' },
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
