import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import type { PlaceLevel } from '../types.ts';
import { formatPlaceWords } from './format-place-words.ts';
import { parsePlace } from './parse-place.ts';

test.each<[string, PlaceLevel, string]>([
  ['www.example.org', 'known', 'example.org'],
  ['www.example.org', 'blocked', 'example.org and every subdomain'],
  ['co.uk', 'blocked', 'co.uk'],
  ['*.example.org', 'known', 'example.org and every subdomain'],
  ['@example.org', 'known', 'every address at example.org'],
  ['@*.example.org', 'known', 'every address at example.org and its subdomains'],
  ['Sam@example.org', 'known', 'sam@example.org'],
  ['+44 7700 900123', 'blocked', '+447700900123'],
])('#formatPlaceWords says what %s covers once it is %s', (text, level, expected) => {
  const parsed = parsePlace(text);

  invariant(parsed.kind === 'place', 'the place reads');

  expect(formatPlaceWords(parsed.place, level)).toBe(expected);
});
