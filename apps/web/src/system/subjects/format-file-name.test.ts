import { expect, test } from 'bun:test';
import { formatFileName } from './format-file-name.ts';

test.each([
  ['plan.csv', 'plan.csv'],
  [null, 'a file with a damaged record'],
])('it words the name %p as %p', (name, expected) => {
  expect(formatFileName(name)).toBe(expected);
});
