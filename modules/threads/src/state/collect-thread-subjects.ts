import type { SubjectRef } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadRow } from './read-thread-row.ts';
import { SUBJECT_LIST } from './thread-schemas.ts';

// What the thread's work belongs to, which is the cause of each action it makes.
export function collectThreadSubjects(
  thread: Pick<ThreadRow, 'thread_id' | 'cause'>,
): readonly SubjectRef[] {
  return [
    { type: THREAD_SUBJECT_TYPE, id: thread.thread_id },
    ...SUBJECT_LIST.parse(JSON.parse(thread.cause)),
  ];
}
