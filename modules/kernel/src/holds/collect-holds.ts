import type { SubjectRef } from '../core-tier/types.ts';
import type { Hold } from '../types.ts';
import { EVERYTHING } from './constants.ts';

export interface HoldFacts {
  readonly holds: readonly Hold[];
  readonly letThrough: readonly SubjectRef[];
}

// The holds that keep work from going on, from the subjects the work belongs to or uses. One that
// was let through still obeys its own holds.
export function collectHolds(facts: HoldFacts, subjects: readonly SubjectRef[]): readonly Hold[] {
  const isThrough = facts.letThrough.some((through) => isListed(through, subjects));

  return facts.holds.filter((hold) =>
    hold.subject.type === EVERYTHING.type ? !isThrough : isListed(hold.subject, subjects),
  );
}

function isListed(subject: SubjectRef, subjects: readonly SubjectRef[]): boolean {
  return subjects.some((other) => other.type === subject.type && other.id === subject.id);
}
