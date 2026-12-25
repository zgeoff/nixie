import { expect, test } from 'bun:test';
import { parseToolInput } from './parse-tool-input.ts';

test.each([
  ['{"bed":"north","rows":[1,2]}', { bed: 'north', rows: [1, 2] }],
  ['', {}],
  ['["north"]', null],
  ['"north"', null],
  ['{"bed":', null],
])('it reads the arguments %j', (input, parsed) => {
  expect(parseToolInput(input)).toStrictEqual(parsed);
});
