import { expect, test } from 'bun:test';
import { buildOpenInput } from './build-open-input.ts';

test('it leaves the secret fields out and keeps the rest', () => {
  expect(buildOpenInput({ gate: 'north', code: 'oak-elm' }, ['code'])).toStrictEqual({
    gate: 'north',
  });
});

test.each([
  { title: 'an operation with no secret input', input: { code: 'oak-elm' }, secretFields: [] },
  { title: 'an input that is no object', input: 'oak-elm', secretFields: ['code'] },
])('it keeps the whole input for $title', (row) => {
  expect(buildOpenInput(row.input, row.secretFields)).toStrictEqual(row.input);
});
