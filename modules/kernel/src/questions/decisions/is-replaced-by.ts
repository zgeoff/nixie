import type { SubjectRef } from '../../core-tier/types.ts';
import { isCausedBy } from './is-caused-by.ts';
import { isSameWork } from './is-same-work.ts';
import type { AskingWork } from './is-same-work.ts';

export interface ReplaceCandidate {
  readonly reason: 'ruling' | 'unknown-send';
  readonly uses: readonly SubjectRef[];
  readonly actorID: string;
  readonly cause: readonly SubjectRef[];
}

// Who a withdrawal speaks for: the same actor, in the same work. Null speaks for nobody in particular,
// as a change to the subject does.
export interface Asker {
  readonly actorID: string;
  readonly cause: readonly SubjectRef[];
}

// Whether an open question about the subject goes. A question about an unknown send stays, because
// what it asks about has happened or not. Under an asker, only that actor's question from the same
// work goes, so one conversation can't take back what another asked.
export function isReplacedBy(
  candidate: ReplaceCandidate,
  subject: SubjectRef,
  asker: (Asker & AskingWork) | null,
  workTypes: ReadonlySet<string>,
): boolean {
  if (candidate.reason !== 'ruling' || !isCausedBy(candidate.uses, subject)) {
    return false;
  }

  return (
    asker === null ||
    (candidate.actorID === asker.actorID && isSameWork(candidate, asker, workTypes))
  );
}
