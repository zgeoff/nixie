import { expect, test } from 'bun:test';
import { parseNoInput } from './parse-no-input.ts';

test.each([
  { name: 'an empty object', input: {}, kind: 'valid' },
  { name: 'an object with a field', input: { all: true }, kind: 'invalid' },
  { name: 'null', input: null, kind: 'invalid' },
])('it reads $name as $kind', (row) => {
  expect(parseNoInput(row.input).kind).toBe(row.kind);
});
