import type { SubjectRef } from '../../system/modules/types.ts';
import { conversationThreadID } from './constants.ts';

// The conversation's own thread. Any other thread, such as a task's, has no name here.
export function nameConversationSubject(subject: SubjectRef): Promise<string | null> {
  const name = subject.id === conversationThreadID ? 'the conversation' : null;

  return Promise.resolve(name);
}
