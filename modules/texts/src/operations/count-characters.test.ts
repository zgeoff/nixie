import { expect, test } from 'bun:test';
import { countCharacters } from './count-characters.ts';

test.each([
  ['', 0],
  ['Hi there', 8],
  ['👍🏽👩‍🌾', 2],
])('it counts the characters that a reader sees in %p as %d', (text, count) => {
  expect(countCharacters(text)).toBe(count);
});
