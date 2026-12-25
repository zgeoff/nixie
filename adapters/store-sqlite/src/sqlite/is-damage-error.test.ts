import { expect, test } from 'bun:test';
import { DatabaseError } from './database-error.ts';
import { isDamageError } from './is-damage-error.ts';

test.each([
  ['SQLITE_NOTADB', true],
  ['SQLITE_CORRUPT', true],
  ['SQLITE_CORRUPT_INDEX', true],
  ['SQLITE_CANTOPEN', false],
  ['SQLITE_IOERR_READ', false],
  ['SQLITE_BUSY', false],
  [undefined, false],
])('it reads the code %s as a damaged file: %p', (code, isDamage) => {
  expect(isDamageError(new DatabaseError('the open failed', code))).toBe(isDamage);
});

test('it reads a schema format that SQLite does not know as a damaged file', () => {
  const error = new DatabaseError('unsupported file format', 'SQLITE_ERROR');

  expect(isDamageError(error)).toBe(true);
});

test('it reads an error that SQLite did not give as no damage', () => {
  expect(isDamageError(new Error('the SQLite worker has stopped'))).toBe(false);
});
