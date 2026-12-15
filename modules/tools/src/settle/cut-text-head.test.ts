import { expect, test } from 'bun:test';
import { cutTextHead } from './cut-text-head';

test.each<[string, string, number, string]>([
  ['plain text', 'abcdef', 3, 'abc'],
  ['a cut at a surrogate pair', 'ab\u{1F331}cd', 3, 'ab'],
  ['a cut after a surrogate pair', 'ab\u{1F331}cd', 4, 'ab\u{1F331}'],
  ['text that fits', 'abc', 10, 'abc'],
])('#cutTextHead keeps the head for %s', (_title, text, chars, expected) => {
  expect(cutTextHead(text, chars)).toBe(expected);
});
