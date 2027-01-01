import { expect, test } from 'bun:test';
import { parseNumber } from './parse-number.ts';

test.each<[string, string, string]>([
  ['a number with spaces', '+44 7700 900123', '+447700900123'],
  ['a number with nonbreaking spaces', '+44\u{A0}7700\u{A0}900862', '+447700900862'],
  ['a number with dashes', '+44-7700-900123', '+447700900123'],
  ['a number with a space around it', ' +447700900123 ', '+447700900123'],
  ['the shortest number', '+123456', '+123456'],
  ['the longest number', '+123456789012345', '+123456789012345'],
])('#parseNumber reads %s', (_title, text, expected) => {
  expect(parseNumber(text)).toBe(expected);
});

test.each<[string, string]>([
  ['an empty text', ''],
  ['a number with no country', '07700 900123'],
  ['a number that is too short', '+12345'],
  ['a number that is too long', '+1234567890123456'],
  ['a number with a letter', '+44 7700 90012x'],
  ['a second plus', '+44+7700900123'],
])('#parseNumber finds no number in %s', (_title, text) => {
  expect(parseNumber(text)).toBeNull();
});
