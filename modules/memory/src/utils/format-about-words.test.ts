import { expect, test } from 'bun:test';
import { formatAboutWords } from './format-about-words.ts';

test.each([
  ['another agent wrote about itself', 'Juniper', 'rambles (about Juniper, in its own words)'],
  ['need no name', null, 'rambles'],
])('it words notes that %s', (_, aboutName, expected) => {
  expect(formatAboutWords('rambles', aboutName)).toBe(expected);
});
