import type { APIError, FailureKind } from '../types.ts';

// Names the status and the kind of a failure, and never the API's own words, which can repeat the
// request or a key.
export function renderAPIFailure(error: APIError, kind: FailureKind): string {
  return error.status === null
    ? `the model API ended its answer with a failure (${kind})`
    : `the model API answered ${String(error.status)} (${kind})`;
}
