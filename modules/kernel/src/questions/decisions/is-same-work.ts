import type { SubjectRef } from '../../core-tier/types.ts';
import { isCausedBy } from './is-caused-by.ts';

export interface Work {
  readonly cause: readonly SubjectRef[];
}

export interface AskingWork extends Work {
  // An actor added beyond the roles, whose work shares its lifetime and may share a grant.
  readonly isAdded: boolean;
}

// Whether the asker does the work that asked. For work that names assignments, or an added actor,
// both must name the same ones, so a shared grant or lifetime says nothing. A question that names
// none, as each older one does, goes to work that shares any subject of it.
export function isSameWork(
  asked: Work,
  asker: AskingWork,
  workTypes: ReadonlySet<string>,
): boolean {
  const theirs = asked.cause.filter((subject) => workTypes.has(subject.type));
  const own = asker.cause.filter((subject) => workTypes.has(subject.type));

  if (!asker.isAdded && theirs.length === 0) {
    return asked.cause.some((subject) => isCausedBy(asker.cause, subject));
  }

  return (
    theirs.length > 0 &&
    theirs.every((subject) => isCausedBy(own, subject)) &&
    own.every((subject) => isCausedBy(theirs, subject))
  );
}
