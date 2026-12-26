import type { SubjectRef } from '../core-tier/types.ts';
import type { Hold } from '../types.ts';
import { EVERYTHING, PAUSED_REASON } from './constants.ts';

export interface HoldFacts {
  readonly holds: readonly Hold[];
  readonly letThrough: readonly SubjectRef[];
}

// The holds that keep work from going on, from the subjects the work belongs to or uses. Work let
// through a pause of all of nixie gets past that pause alone, and still obeys every other hold on
// all of nixie, such as a restored store's, and the holds on its own subjects.
export function collectHolds(facts: HoldFacts, subjects: readonly SubjectRef[]): readonly Hold[] {
  const isThrough = facts.letThrough.some((through) => isListed(through, subjects));

  return facts.holds.filter((hold) =>
    hold.subject.type === EVERYTHING.type
      ? !isThrough || hold.reason !== PAUSED_REASON
      : isListed(hold.subject, subjects),
  );
}

function isListed(subject: SubjectRef, subjects: readonly SubjectRef[]): boolean {
  return subjects.some((other) => other.type === subject.type && other.id === subject.id);
}
