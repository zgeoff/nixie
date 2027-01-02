import type { SubjectRef } from '@heynixie/kernel';

export function pickStandingCause(
  cause: readonly SubjectRef[],
  grant: SubjectRef | null,
): readonly SubjectRef[] {
  if (grant === null) {
    return cause;
  }

  return cause.filter((subject) => subject.type !== grant.type || subject.id !== grant.id);
}
