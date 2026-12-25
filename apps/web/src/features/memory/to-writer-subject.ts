import type { SubjectRef } from '../../system/modules/types.ts';

const TASK_THREAD_PREFIX = 'tasks/';

// The record whose name says where an item was written. null for a task's thread, which no page names.
export function toWriterSubject(threadID: string): SubjectRef | null {
  return threadID.startsWith(TASK_THREAD_PREFIX) ? null : { type: 'threads.thread', id: threadID };
}
