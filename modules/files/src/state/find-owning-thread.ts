import type { SubjectRef } from '@heynixie/kernel';

// The thread an action was made in: the last one its cause names, such as a task's own thread when
// the conversation started the task. Only that thread owns what the action makes, so a task never
// opens the conversation's files. null when the cause names no thread.
export function findOwningThread(cause: readonly SubjectRef[], threadType: string): string | null {
  return cause.findLast((subject) => subject.type === threadType)?.id ?? null;
}
