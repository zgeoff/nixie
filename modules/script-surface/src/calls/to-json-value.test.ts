import { expect, test } from 'bun:test';
import { toJSONValue } from './to-json-value.ts';

test.each([
  [undefined, null],
  [{ bed: 'a', depth: undefined }, { bed: 'a' }],
  [
    [1, null, 'two'],
    [1, null, 'two'],
  ],
])('it keeps %p as JSON holds it', (value, kept) => {
  expect(toJSONValue(value)).toStrictEqual(kept);
});
