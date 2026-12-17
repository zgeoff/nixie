import { expect, test } from 'bun:test';
import { buildStoredFields } from './build-stored-fields.ts';

test.each([
  {
    name: 'a string field',
    value: { token: 'abc', user: 'kim' },
    stored: { token: '#abc', user: 'kim' },
  },
  { name: 'a field that is not a string', value: { code: [1, 2] }, stored: { code: '#[1,2]' } },
  { name: 'a missing field', value: { user: 'kim' }, stored: { user: 'kim' } },
  { name: 'a value that is not an object', value: 'abc', stored: 'abc' },
])('#buildStoredFields digests $name', (row) => {
  expect(buildStoredFields(row.value, ['token', 'code'], (text) => `#${text}`)).toStrictEqual(
    row.stored,
  );
});
