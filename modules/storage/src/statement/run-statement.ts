import { STATEMENT_FAILURES } from './constants.ts';

// Runs one statement of a transaction's work, and remembers the error of one that fails.
export async function runStatement<T>(statement: () => Promise<T>): Promise<T> {
  try {
    return await statement();
  } catch (error) {
    if (error instanceof Error) {
      STATEMENT_FAILURES.add(error);
    }

    throw error;
  }
}
