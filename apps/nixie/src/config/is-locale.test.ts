import { expect, test } from 'bun:test';
import { isLocale } from './is-locale.ts';

test.each([
  ['en', true],
  ['en-AU', true],
  ['zh-cmn-Hans', true],
  ['de-DE-u-co-phonebk', true],
  ['i-klingon', true],
  ['', false],
  ['en_AU', false],
  ['en-', false],
  ['en-u', false],
  ['e', false],
  ['en AU', false],
])('it reads %p as a language tag: %p', (value, expected) => {
  expect(isLocale(value)).toBe(expected);
});
