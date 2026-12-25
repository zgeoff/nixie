import { DatabaseError } from '../sqlite/database-error.ts';

// Whether the file system or SQLite failed a read or a write, as a full disk does. Any other error is
// a bug.
export function isSystemError(error: unknown): error is Error {
  return (
    error instanceof DatabaseError ||
    (error instanceof Error && 'errno' in error && typeof error.errno === 'number')
  );
}
