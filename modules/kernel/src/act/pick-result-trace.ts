import type { SubjectRef } from '../core-tier/types.ts';
import type { ActionResult } from '../types.ts';

export interface ResultTrace {
  readonly sources?: readonly SubjectRef[];
  readonly isPrivate?: true;
}

// The sources and privacy of a result, so a later result for the same action, such as its send's
// outcome, keeps them.
export function pickResultTrace(result: ActionResult): ResultTrace {
  const sources =
    'sources' in result && result.sources !== undefined ? { sources: result.sources } : {};

  const privacy = 'isPrivate' in result && result.isPrivate ? { isPrivate: true as const } : {};

  return { ...sources, ...privacy };
}
