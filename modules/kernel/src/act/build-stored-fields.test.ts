import { expect, test } from 'bun:test';
import { buildStoredFields } from './build-stored-fields.ts';

test.each([
  {
    name: 'a mark in place of each named field',
    value: { token: 'abc', code: [1, 2], user: 'kim' },
    stored: {
      token: expect.stringMatching(/^nixie-keeps-no-copy/u),
      code: expect.stringMatching(/^nixie-keeps-no-copy/u),
      user: 'kim',
    },
  },
  { name: 'no mark for a missing field', value: { user: 'kim' }, stored: { user: 'kim' } },
  { name: 'a value that is not an object as it is', value: 'abc', stored: 'abc' },
])('#buildStoredFields keeps $name', (row) => {
  expect(buildStoredFields(row.value, ['token', 'code'])).toStrictEqual(row.stored);
});
