import { expect, test } from 'bun:test';
import { isSingleAddress } from './is-single-address.ts';

test.each([
  ['192.168.1.20/32', true],
  ['192.168.1.0/24', false],
  ['fd00::7/128', true],
  ['fd00::/32', false],
])('it says whether %s is one address', (range, isSingle) => {
  expect(isSingleAddress(range)).toBe(isSingle);
});
