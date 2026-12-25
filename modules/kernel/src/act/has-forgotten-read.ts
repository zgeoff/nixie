import type { SubjectRef } from '../core-tier/types.ts';

// Whether a forget erased one of the subjects that something was read from.
export function hasForgottenRead(
  reads: readonly SubjectRef[],
  erased: readonly SubjectRef[],
): boolean {
  return reads.some((read) =>
    erased.some((subject) => subject.type === read.type && subject.id === read.id),
  );
}
