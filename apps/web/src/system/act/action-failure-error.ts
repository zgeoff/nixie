import type { UnfinishedResult } from '../types.ts';

// An action that ended without running, as the value the API answered. A page reads its result to
// say what happened; the query layer treats it as a failed read.
export class ActionFailureError extends Error {
  readonly result: UnfinishedResult;

  constructor(operation: string, result: UnfinishedResult) {
    super(`${operation} ended ${result.kind}`);

    this.name = 'ActionFailureError';
    this.result = result;
  }
}
