import { expect, test } from 'bun:test';
import { isAddressPattern } from './is-address-pattern';

test.each([['*'], ['*@example.org'], ['sam@*'], ['*.example.org'], ['*@*.example.org']])(
  '#isAddressPattern accepts %s, which can match an address',
  (pattern) => {
    expect(isAddressPattern(pattern)).toBe(true);
  },
);

test.each([
  ['https://example.test/*'],
  ['registry.npmjs.org'],
  ['sam@example.org'],
  ['example.test:*'],
  ['https://*.example.test/path/*'],
])('#isAddressPattern rejects %s, which can match no address', (pattern) => {
  expect(isAddressPattern(pattern)).toBe(false);
});
