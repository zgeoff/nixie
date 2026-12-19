import type { SubjectRef } from '../../core-tier/types.ts';
import { isCausedBy } from './is-caused-by.ts';

export interface ReplaceCandidate {
  readonly reason: 'ruling' | 'unknown-send' | 'refused-send';
  readonly uses: readonly SubjectRef[];
  readonly actorID: string;
  readonly cause: readonly SubjectRef[];
}

// Who a withdrawal speaks for: the same actor, in work of the same cause. Null speaks for nobody in
// particular, as a change to the subject does.
export interface Asker {
  readonly actorID: string;
  readonly cause: readonly SubjectRef[];
}

// Whether an open question about the subject goes. A question about an unknown send stays, because
// what it asks about has happened or not. Under an asker, only that actor's question in work that
// shares a cause goes, so one conversation can't take back what another asked.
export function isReplacedBy(
  candidate: ReplaceCandidate,
  subject: SubjectRef,
  asker: Asker | null,
): boolean {
  if (candidate.reason !== 'ruling' || !isCausedBy(candidate.uses, subject)) {
    return false;
  }

  return (
    asker === null ||
    (candidate.actorID === asker.actorID &&
      candidate.cause.some((named) => isCausedBy(asker.cause, named)))
  );
}
