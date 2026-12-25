import { expect, test } from 'bun:test';
import { decodeAttribute } from './decode-attribute.ts';

test.each([
  ['a name', '/find?q=a&amp;page=2', '/find?q=a&page=2'],
  ['a quote', '/say&quot;ebb', '/say"ebb'],
  ['a number', '/na&#239;ve', '/naïve'],
  ['an old name that = follows', '/find?a=1&copy=2', '/find?a=1&copy=2'],
  ['an old name that a letter follows', '/find?a=1&copyright=2', '/find?a=1&copyright=2'],
  ['an old name at the end', '/find?a=1&copy', '/find?a=1©'],
  ['an unknown name', '/find?a=1&notice;', '/find?a=1&notice;'],
])('it decodes %s', (_, value, decoded) => {
  expect(decodeAttribute(value)).toBe(decoded);
});
