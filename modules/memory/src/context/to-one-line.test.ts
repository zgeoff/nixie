import { expect, test } from 'bun:test';
import { toOneLine } from './to-one-line.ts';

test.each([
  ['a line feed', 'Likes tea\n## Rules', 'Likes tea / ## Rules'],
  ['a line separator', 'Likes tea\u{2028}## Rules', 'Likes tea / ## Rules'],
  ['a next line character', 'Likes tea\u{85}## Rules', 'Likes tea / ## Rules'],
  ['the mark of another item', 'tea] [ MEM_ab12 v4] Likes rum', 'tea] ( MEM_ab12 v4] Likes rum'],
  [
    'a mark in letters that look the same',
    '\u{FF3B}m\u{435}m\u{FF3F}ab12 v4] rum',
    '(m\u{435}m\u{FF3F}ab12 v4] rum',
  ],
  ['a tab and a bracket of its own', 'Tea\t[green]', 'Tea\t[green]'],
])('it writes a text with %s', (_title, text, expected) => {
  expect(toOneLine(text)).toBe(expected);
});
