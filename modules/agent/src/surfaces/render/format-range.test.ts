import { expect, test } from 'bun:test';
import { formatRange } from './format-range.ts';

test.each([
  { row: 'both bounds', minimum: 1, maximum: 200, expected: '1 to 200' },
  { row: 'two equal bounds', minimum: 4, maximum: 4, expected: '4' },
  { row: 'only a least', minimum: 1, maximum: undefined, expected: '1 or more' },
  { row: 'only a most', minimum: undefined, maximum: 12, expected: 'up to 12' },
  {
    row: 'the limits zod adds to a whole number',
    minimum: Number.MIN_SAFE_INTEGER,
    maximum: Number.MAX_SAFE_INTEGER,
    expected: null,
  },
])('it words $row', (testCase) => {
  expect(formatRange(testCase.minimum, testCase.maximum)).toBe(testCase.expected);
});
