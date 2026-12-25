import { expect, test } from 'bun:test';
import { isPublicSuffix } from './is-public-suffix.ts';

test.each<[string, boolean]>([
  ['org', true],
  ['co.uk', true],
  ['github.io', true],
  ['example.org', false],
  ['localhost', false],
  ['10.0.0.1', false],
])('#isPublicSuffix reads %s as %p', (host, expected) => {
  expect(isPublicSuffix(host)).toBe(expected);
});
