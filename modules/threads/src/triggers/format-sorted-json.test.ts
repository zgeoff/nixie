import { expect, test } from 'bun:test';
import type { JsonValue } from '@heynixie/kernel';
import { formatSortedJSON } from './format-sorted-json.ts';

test.each([
  [null, 'null'],
  ['a "b"', String.raw`"a \"b\""`],
  [{ sender: 1, box: { to: true, from: [] } }, '{"box":{"from":[],"to":true},"sender":1}'],
  [[{ sender: 1, box: 2 }, 3], '[{"box":2,"sender":1},3]'],
] satisfies [JsonValue, string][])('it writes %j as %s', (value, written) => {
  expect(formatSortedJSON(value)).toBe(written);
});
