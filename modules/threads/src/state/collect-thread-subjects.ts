import type { SubjectRef } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadRow } from './read-thread-row.ts';
import { SUBJECT_LIST } from './thread-schemas.ts';

// What the thread's work belongs to, which is the cause of each action it makes: the run is in it
// only while the run lasts.
export function collectThreadSubjects(
  thread: Pick<ThreadRow, 'thread_id' | 'cause' | 'run_type' | 'run_id'>,
): readonly SubjectRef[] {
  return [
    { type: THREAD_SUBJECT_TYPE, id: thread.thread_id },
    ...SUBJECT_LIST.parse(JSON.parse(thread.cause)),
    ...(thread.run_type === null || thread.run_id === null
      ? []
      : [{ type: thread.run_type, id: thread.run_id }]),
  ];
}
