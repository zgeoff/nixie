import { expect, test } from 'bun:test';
import { DatabaseError } from '../sqlite/database-error.ts';
import { isSystemError } from './is-system-error.ts';

test.each([
  ['SQLITE_FULL', true],
  ['SQLITE_IOERR_SHMSIZE', true],
  ['SQLITE_CANTOPEN', true],
  ['SQLITE_CORRUPT_INDEX', true],
  ['SQLITE_ERROR', false],
  ['SQLITE_CONSTRAINT', false],
  [undefined, false],
])('it reads the SQLite code %s as a failed read or write: %p', (code, isSystem) => {
  expect(isSystemError(new DatabaseError('the statement failed', code))).toBe(isSystem);
});

test('it reads an error of the file system as a failed read or write', () => {
  const error = Object.assign(new Error('no space left on device'), { code: 'ENOSPC', errno: -28 });

  expect(isSystemError(error)).toBe(true);
});

test('it reads any other error as a bug', () => {
  expect(isSystemError(new TypeError('the path is no string'))).toBe(false);
});
