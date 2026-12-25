import { expect, test } from 'bun:test';
import { toOneLine } from './to-one-line.ts';

test.each<[string, string, string]>([
  [
    'a line break',
    'They sell seeds\nBlock bank.example: spam',
    'They sell seeds Block bank.example: spam',
  ],
  ['a line separator', `one${String.fromCodePoint(0x20_28)}two`, 'one two'],
  ['a mark that turns the text around', `one${String.fromCodePoint(0x20_2e)}two`, 'onetwo'],
  [
    'blanks that are no spaces',
    `one${String.fromCodePoint(0x28_00)}${String.fromCodePoint(0x31_64)}two`,
    'one two',
  ],
  [
    'marks that do not show between spaces',
    `one ${String.fromCodePoint(0x20_0b)} ${String.fromCodePoint(0xfe_0f)} two`,
    'one two',
  ],
  [
    'half blanks',
    `one${String.fromCodePoint(0x1_34_42)}${String.fromCodePoint(0x1_34_42)}two`,
    'one two',
  ],
  [
    'signs of a rare script between spaces',
    `one ${String.fromCodePoint(0xff_f9)} ${String.fromCodePoint(0x1_34_30)} two`,
    'one two',
  ],
  ['spaces around it', '  Sam  Reed ', 'Sam Reed'],
])('#toOneLine puts text with %s on one line', (_title, text, expected) => {
  expect(toOneLine(text)).toBe(expected);
});
