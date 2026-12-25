import { expect, test } from 'bun:test';
import { formatParsedPlace } from './format-parsed-place.ts';

test.each<[string, string]>([
  ['Shop.example', 'site shop.example'],
  ['not a place', 'unreadable'],
])('it formats %s as %s', (text, expected) => {
  expect(formatParsedPlace(text)).toBe(expected);
});
