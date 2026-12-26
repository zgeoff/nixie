import { expect, test } from 'bun:test';
import { formatSentenceStart } from './format-sentence-start.ts';

test.each([
  ['no rule allows garden.water', 'No rule allows garden.water'],
  ['nixie itself asked for this', 'nixie itself asked for this'],
  ['', ''],
])('it writes %p as the start of a sentence, %p', (text, expected) => {
  expect(formatSentenceStart(text)).toBe(expected);
});
