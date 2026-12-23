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

// Whether the store threw this error for a statement, so a caller that goes on after its work's own
// refusal never goes on after a store that failed.
export function isStatementFailure(error: unknown): boolean {
  return error instanceof Error && failures.has(error);
}
