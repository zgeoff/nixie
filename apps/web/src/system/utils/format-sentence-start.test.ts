import { expect, test } from 'bun:test';
import { formatSentenceStart } from './format-sentence-start.ts';

test.each([
  ['no rule allows garden.water', 'No rule allows garden.water'],
  ['', ''],
])('it starts %p with a capital', (text, expected) => {
  expect(formatSentenceStart(text)).toBe(expected);
});
