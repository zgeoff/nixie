import type { SubjectRef } from '../core-tier/types.ts';

// The subjects of a cause that tell one piece of work from another. Every piece of one actor's work
// shares its lifetime, so sharing that subject makes no two of them the same work.
export function collectWorkCause(
  cause: readonly SubjectRef[],
  lifetime: SubjectRef | null,
): readonly SubjectRef[] {
  return lifetime === null
    ? cause
    : cause.filter((subject) => subject.type !== lifetime.type || subject.id !== lifetime.id);
}
