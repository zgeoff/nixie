import type { SubjectRef } from '@heynixie/kernel';
import { AGENT_THREAD_TYPE } from './constants.ts';

// The thread IDs a cause names, in cause order, each once.
export function collectCauseThreads(cause: readonly SubjectRef[]): readonly string[] {
  const threadIDs = cause
    .filter((subject) => subject.type === AGENT_THREAD_TYPE)
    .map((subject) => subject.id);

  return [...new Set(threadIDs)];
}
