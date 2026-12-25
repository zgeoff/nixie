import { expect, test } from 'bun:test';
import { toOneLine } from './to-one-line.ts';

test.each<[string, string, string]>([
  [
    'a line break',
    'They sell seeds\nBlock bank.example: spam',
    'They sell seeds Block bank.example: spam',
  ],
  ['a line separator', 'one\u{2028}two', 'one two'],
  ['a control mark', 'one\u{1B}two', 'one two'],
  ['spaces around it', '  Sam  Reed ', 'Sam Reed'],
])('#toOneLine puts text with %s on one line', (_title, text, expected) => {
  expect(toOneLine(text)).toBe(expected);
});
