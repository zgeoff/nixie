import type { SubjectRef } from '../../system/modules/types.ts';

const TASK_THREAD_PREFIX = 'tasks/';

// The record whose name says who wrote an item: the task whose thread it is, or else the thread.
export function toWriterSubject(threadID: string): SubjectRef {
  return threadID.startsWith(TASK_THREAD_PREFIX)
    ? { type: 'tasks.task', id: threadID.slice(TASK_THREAD_PREFIX.length) }
    : { type: 'threads.thread', id: threadID };
}
