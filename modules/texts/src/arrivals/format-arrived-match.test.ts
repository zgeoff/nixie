import { expect, test } from 'bun:test';
import { formatArrivedMatch } from './format-arrived-match.ts';

test.each([
  [{}, 'a text'],
  [{ from: ['Garden Club'] }, 'a text from Garden Club'],
  [
    { from: ['Garden Club', '+15550100001'], body: 'code' },
    "a text from Garden Club or +15550100001 with 'code' in it",
  ],
])('it words %j as %p', (match, words) => {
  expect(formatArrivedMatch(match)).toBe(words);
});
