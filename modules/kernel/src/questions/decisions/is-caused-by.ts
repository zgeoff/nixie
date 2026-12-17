import type { SubjectRef } from '../../core-tier/types.ts';

export function isCausedBy(cause: readonly SubjectRef[], subject: SubjectRef): boolean {
  return cause.some((named) => named.type === subject.type && named.id === subject.id);
}
