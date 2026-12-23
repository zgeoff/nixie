import { STATEMENT_FAILURES } from './constants.ts';

// Whether the store threw this error for a statement, so a caller that goes on after its work's own
// refusal never goes on after a store that failed.
export function isStatementFailure(error: unknown): boolean {
  return error instanceof Error && STATEMENT_FAILURES.has(error);
}
