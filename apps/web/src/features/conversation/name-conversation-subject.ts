import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { MESSAGE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { PUBLIC_THREAD_TYPE, PUBLISHED_MESSAGE_TYPE } from './constants.ts';
import { describeOrdinaryThread } from './threads/describe-ordinary-thread.ts';

// A thread by its subject, and a message of any thread. The inbox of an agent has no name here,
// because what the agent asks for names its thread too.
export async function nameConversationSubject(
  subject: SubjectRef,
  read: ReadAct,
): Promise<string | null> {
  if (subject.type === MESSAGE_SUBJECT_TYPE || subject.type === PUBLISHED_MESSAGE_TYPE) {
    return 'a message';
  }

  if (subject.id === CONVERSATION_THREAD_ID) {
    return 'the conversation';
  }

  if (subject.type !== PUBLIC_THREAD_TYPE) {
    return null;
  }

  const thread = await describeOrdinaryThread(subject.id, read);

  return thread === null ? null : `the thread “${thread.label}”`;
}
