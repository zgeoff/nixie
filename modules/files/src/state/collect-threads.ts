import type { SubjectRef } from '@heynixie/kernel';

// The threads an action was made in, out of everything that led to it.
export function collectThreads(
  cause: readonly SubjectRef[],
  threadType: string,
): readonly string[] {
  return cause.filter((subject) => subject.type === threadType).map((subject) => subject.id);
}
