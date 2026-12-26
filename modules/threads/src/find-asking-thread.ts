import type { SubjectRef } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from './constants.ts';

// The thread that an action works for: the last one its cause names, or null when no thread asks. A
// script runs on a thread of its own, which its cause names first, and works for the one that started
// it.
export function findAskingThread(cause: readonly SubjectRef[]): string | null {
  return cause.findLast((subject) => subject.type === THREAD_SUBJECT_TYPE)?.id ?? null;
}
