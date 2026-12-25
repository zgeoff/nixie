import { expect, test } from 'bun:test';
import { isLockError } from './is-lock-error.ts';
import { DatabaseError } from './sqlite/database-error.ts';

test.each([
  ['SQLITE_BUSY', true],
  ['SQLITE_BUSY_RECOVERY', true],
  ['SQLITE_PROTOCOL', true],
  ['SQLITE_NOTADB', false],
  ['SQLITE_CORRUPT', false],
  ['SQLITE_CANTOPEN', false],
  [undefined, false],
])('it reads the code %s as a lock of another connection: %p', (code, isLock) => {
  expect(isLockError(new DatabaseError('the open failed', code))).toBe(isLock);
});

test('it reads an error that SQLite did not give as no lock', () => {
  expect(isLockError(new Error('SQLITE_BUSY'))).toBe(false);
});
