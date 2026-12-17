import { collectCauseThreads } from '@heynixie/agent';
import type { SubjectRef } from '@heynixie/kernel';

// The files a caller sees are its thread's: the last thread its cause names, such as a task's own,
// which a job's runs share, or the home thread's when the cause names no thread. The kernel fills the cause from the capability, so no
// input can claim another thread.
export function pickScope(cause: readonly SubjectRef[], homeThreadID: string): string {
  return collectCauseThreads(cause.toReversed()).at(0) ?? homeThreadID;
}
