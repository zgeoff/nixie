import type { DueResult } from '../types.ts';

// A handler's result, checked inside the delivery's nested scope, so a malformed one counts as a
// throw: it rolls back the handler's writes and backs the timer off like any other failure.
export function parseDueResult(value: unknown): DueResult {
  if (typeof value === 'object' && value !== null && 'kind' in value) {
    if (value.kind === 'done') {
      return { kind: 'done' };
    }

    if (value.kind === 'retry' && 'reason' in value && typeof value.reason === 'string') {
      return { kind: 'retry', reason: value.reason };
    }
  }

  throw new TypeError(
    `return { kind: 'done' } or { kind: 'retry', reason } from a due handler, not ${JSON.stringify(value)}`,
  );
}
