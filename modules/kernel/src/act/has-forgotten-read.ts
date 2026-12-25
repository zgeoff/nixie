import type { SubjectRef } from '../core-tier/types.ts';

export function hasForgottenRead(
  reads: readonly SubjectRef[],
  erased: readonly SubjectRef[],
): boolean {
  return reads.some((read) =>
    erased.some((subject) => subject.type === read.type && subject.id === read.id),
  );
}
