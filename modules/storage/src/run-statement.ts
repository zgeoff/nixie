const failures = new WeakSet<Error>();

// Runs one statement of a transaction's work, and remembers the error of one that fails.
export async function runStatement<T>(statement: () => Promise<T>): Promise<T> {
  try {
    return await statement();
  } catch (error) {
    if (error instanceof Error) {
      failures.add(error);
    }

    throw error;
  }
}

// SQLite's codes for a statement that is wrong by itself, on a store that works. A trigger is no
// part of any schema here, so its refusal stands for the store's own.
const FAULTY_STATEMENT = /^SQLITE_(?:CONSTRAINT(?!_TRIGGER)\w*|ERROR|MISMATCH|RANGE|TOOBIG)$/u;

// Whether the store itself failed a statement, such as on a full disk. A statement that broke a
// constraint or named no table is a fault of the code that sent it.
export function isStoreFailure(error: unknown): boolean {
  if (!isStatementFailure(error)) {
    return false;
  }

  const code: unknown = error instanceof Error && 'code' in error ? error.code : undefined;

  return typeof code !== 'string' || !FAULTY_STATEMENT.test(code);
}

// Whether the store threw this error for a statement, so a caller that goes on after its work's own
// refusal never goes on after a store that failed.
export function isStatementFailure(error: unknown): boolean {
  return error instanceof Error && failures.has(error);
}
