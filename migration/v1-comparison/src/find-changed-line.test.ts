import { expect, test } from 'bun:test';
import { findChangedLine } from './find-changed-line.ts';

test.each([
  ['Sow.\nWater.\n', 'Sow.\nWater.\n', null],
  ['Sow.\nWater.\n', 'Sow.\nWeed.\n', 2],
  ['Sow.\n', 'Sow.\nWater.\n', 2],
  ['Sow.\nWater.\n', 'Sow.\n', 2],
])('it finds where %p and %p first differ: %p', (before, after, expected) => {
  expect(findChangedLine(before, after)).toStrictEqual(expected);
});
