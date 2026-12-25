import { expect, test } from 'bun:test';
import { cutOutsideText } from './cut-outside-text.ts';

test.each([
  ['a short text whole', 'Rakes a bed. Use it at dawn.', 'Rakes a bed. Use it at dawn.'],
  ['a line break as a space', 'Rakes a bed\n  at dawn.', 'Rakes a bed at dawn.'],
  [
    'control characters as a space',
    `Rakes${String.fromCodePoint(1).repeat(3)}a bed.`,
    'Rakes a bed.',
  ],
  [
    'half of a pair as a mark',
    `Rakes a bed${String.fromCodePoint(0xd8_00)}.`,
    `Rakes a bed${String.fromCodePoint(0xff_fd)}.`,
  ],
  ['a very long text cut', 'x'.repeat(401), `${'x'.repeat(400)}…`],
  [
    'a mark for a pair that the cut splits',
    `${'x'.repeat(399)}${String.fromCodePoint(0x1_f3_31)} grows`,
    `${'x'.repeat(399)}${String.fromCodePoint(0xff_fd)}…`,
  ],
])('it shows %s', (_name, text, shown) => {
  expect(cutOutsideText(text)).toBe(shown);
});
