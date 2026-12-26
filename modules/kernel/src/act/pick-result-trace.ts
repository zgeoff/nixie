import type { SubjectRef } from '../core-tier/types.ts';
import type { ActionResult } from '../types.ts';

export interface ResultTrace {
  readonly sources?: readonly SubjectRef[];
}

// The sources of a result, so a later result for the same action, such as its send's outcome, keeps
// them.
export function pickResultTrace(result: ActionResult): ResultTrace {
  return 'sources' in result && result.sources !== undefined ? { sources: result.sources } : {};
}
