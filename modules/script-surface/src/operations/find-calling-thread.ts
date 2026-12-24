import type { SubjectRef } from '@heynixie/kernel';

// The thread that acts comes first in the cause, before any that started it.
export function findCallingThread(cause: readonly SubjectRef[]): string | null {
  return cause.find((subject) => subject.type === 'threads.thread')?.id ?? null;
}
