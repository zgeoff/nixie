import { expect, test } from 'bun:test';
import { decodeNumberReference } from './decode-number-reference.ts';

test.each([
  ['#39', "'"],
  ['#x2014', '—'],
  ['#X2014', '—'],
  ['#128674', '🚢'],
  ['#146', '’'],
  ['#xD800', '\u{FFFD}'],
  ['#0', '\u{FFFD}'],
  ['#x110000', '\u{FFFD}'],
])('it decodes %s as %p', (reference, character) => {
  expect(decodeNumberReference(reference)).toBe(character);
});
