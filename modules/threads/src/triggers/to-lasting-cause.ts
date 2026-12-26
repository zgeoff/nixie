import type { SubjectRef } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import { SUBJECT_LIST } from '../state/thread-schemas.ts';

// The cause without the run of the thread that asked, so stopping that run leaves standing what the
// thread set in it. A run is a subject of the feature that runs the thread, and comes after the
// thread, beside what the thread itself is for.
export function toLastingCause(
  cause: readonly SubjectRef[],
  thread: Pick<ThreadRow, 'thread_id' | 'feature' | 'cause'>,
): readonly SubjectRef[] {
  const place = cause.findLastIndex(
    (subject) => subject.type === THREAD_SUBJECT_TYPE && subject.id === thread.thread_id,
  );

  const own = SUBJECT_LIST.parse(JSON.parse(thread.cause));

  return cause.filter(
    (subject, index) =>
      index <= place ||
      !subject.type.startsWith(`${thread.feature}.`) ||
      own.some((kept) => kept.type === subject.type && kept.id === subject.id),
  );
}
