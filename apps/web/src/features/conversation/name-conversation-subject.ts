import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { MESSAGE_SUBJECT_TYPE, THREAD_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import { PUBLIC_THREAD_TYPE, PUBLISHED_MESSAGE_TYPE } from './constants.ts';
import { describeOrdinaryThread } from './threads/describe-ordinary-thread.ts';

// A thread by its subject, and a message of any thread. A question stored before threads names the
// inbox alone, and that inbox has the ID of its thread, so an inbox is read as a thread too. Any other
// inbox has no thread of its ID and gets no name.
export async function nameConversationSubject(
  subject: SubjectRef,
  read: ReadAct,
): Promise<string | null> {
  if (subject.type === MESSAGE_SUBJECT_TYPE || subject.type === PUBLISHED_MESSAGE_TYPE) {
    return 'a message';
  }

  if (subject.type !== PUBLIC_THREAD_TYPE && subject.type !== THREAD_SUBJECT_TYPE) {
    return null;
  }

  const inboxID = subject.type === THREAD_SUBJECT_TYPE ? subject.id : undefined;

  const thread = await describeOrdinaryThread(subject.id, read, inboxID);

  return thread === null ? null : `the thread “${thread.label}”`;
}
