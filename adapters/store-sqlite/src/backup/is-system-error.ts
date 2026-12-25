import { DatabaseError } from '../sqlite/database-error.ts';
import { isDamageError } from '../sqlite/is-damage-error.ts';

// SQLite adds the detail after each of these, such as SQLITE_IOERR_READ. A wrong statement has another
// code, and an error in the worker's own code has none.
const DISK_CODES = [
  'SQLITE_FULL',
  'SQLITE_IOERR',
  'SQLITE_CANTOPEN',
  'SQLITE_READONLY',
  'SQLITE_PERM',
  'SQLITE_BUSY',
  'SQLITE_PROTOCOL',
];

// Whether the file system or SQLite failed a read or a write, as a full disk does. Any other error is
// a bug.
export function isSystemError(error: unknown): error is Error {
  if (!(error instanceof Error)) {
    return false;
  }

  const code = 'code' in error ? String(error.code) : '';

  if (error instanceof DatabaseError || code.startsWith('SQLITE_')) {
    return (
      isDamageError(new DatabaseError(error.message, code)) ||
      DISK_CODES.some((known) => code.startsWith(known))
    );
  }

  return 'errno' in error && typeof error.errno === 'number';
}
