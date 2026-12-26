import { DatabaseError } from './database-error.ts';

// SQLite gives a header with an impossible schema format the code of any wrong statement.
const FORMAT_MESSAGE = 'unsupported file format';

// Whether SQLite read the file and found no whole database in it, so that no other user, program or
// later try could open it.
export function isDamageError(error: unknown): boolean {
  return (
    error instanceof DatabaseError &&
    (error.code === 'SQLITE_NOTADB' ||
      error.code?.startsWith('SQLITE_CORRUPT') === true ||
      error.message === FORMAT_MESSAGE)
  );
}
