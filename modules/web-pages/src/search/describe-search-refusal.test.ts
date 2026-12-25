import { expect, test } from 'bun:test';
import { describeSearchRefusal } from './describe-search-refusal.ts';

test.each([
  [
    { kind: 'refused', detail: 'The key is not valid' },
    'The search provider refused the search. It says: The key is not valid',
  ],
  [{ kind: 'failed', detail: null }, "The search provider couldn't answer."],
] as const)('it words the refusal %p', (refusal, sentence) => {
  expect(describeSearchRefusal(refusal)).toBe(sentence);
});
