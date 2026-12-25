import { DatabaseError } from './database-error.ts';

// Whether SQLite read the file and found no whole database in it, so that no other user, program or
// later try could open it.
export function isDamageError(error: unknown): boolean {
  return (
    error instanceof DatabaseError &&
    (error.code === 'SQLITE_NOTADB' || error.code?.startsWith('SQLITE_CORRUPT') === true)
  );
}
