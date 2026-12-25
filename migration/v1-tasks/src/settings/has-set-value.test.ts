import { expect, test } from 'bun:test';
import { hasSetValue } from './has-set-value';

test.each([
  ['nothing', undefined, false],
  ['a key with no value', null, false],
  ['an empty map', {}, false],
  ['empty maps in a map', { default: {}, max: {} }, false],
  ['a value at the top', 'lots', true],
  ['a value in a map in a map', { default: {}, max: { dollars: 5 } }, true],
])('it tells whether %s sets anything', (_case, value, expected) => {
  expect(hasSetValue(value)).toBe(expected);
});
