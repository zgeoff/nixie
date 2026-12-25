import { expect, test } from 'bun:test';
import { sliceCodePoints } from './slice-code-points.ts';

test.each([
  { name: 'the first characters', start: 0, end: 2, slice: 'a🌧' },
  { name: 'the last characters', start: -2, end: undefined, slice: '🌧b' },
  { name: 'all of a text that is shorter', start: 0, end: 9, slice: 'a🌧b' },
])('it takes $name, and never half of an emoji', (row) => {
  expect(sliceCodePoints('a🌧b', row.start, row.end)).toBe(row.slice);
});
