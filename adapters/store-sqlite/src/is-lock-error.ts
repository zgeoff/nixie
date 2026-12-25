import { DatabaseError } from './sqlite/database-error.ts';

// SQLite gives some busy errors a longer code, such as SQLITE_BUSY_RECOVERY, and gives
// SQLITE_PROTOCOL when another process keeps the locks of the write-ahead log.
export function isLockError(error: unknown): boolean {
  return (
    error instanceof DatabaseError &&
    (error.code?.startsWith('SQLITE_BUSY') === true || error.code === 'SQLITE_PROTOCOL')
  );
}
