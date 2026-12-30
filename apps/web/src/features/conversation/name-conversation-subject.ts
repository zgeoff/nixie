import type { SubjectRef } from '../../system/modules/types.ts';
import { MESSAGE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { PUBLISHED_MESSAGE_TYPE } from './constants.ts';

// The conversation's own thread, and a message of any thread. Another thread, such as a task's, has
// no name here.
export function nameConversationSubject(subject: SubjectRef): Promise<string | null> {
  if (subject.type === MESSAGE_SUBJECT_TYPE || subject.type === PUBLISHED_MESSAGE_TYPE) {
    return Promise.resolve('a message');
  }

  const name = subject.id === CONVERSATION_THREAD_ID ? 'the conversation' : null;

  return Promise.resolve(name);
}
