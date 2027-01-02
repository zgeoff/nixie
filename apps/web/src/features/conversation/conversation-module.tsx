import type { WebModule } from '../../system/modules/types.ts';
import { MESSAGE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import { PUBLIC_THREAD_TYPE, PUBLISHED_MESSAGE_TYPE } from './constants.ts';
import { ConversationProvider } from './conversation-provider.tsx';
import { nameConversationSubject } from './name-conversation-subject.ts';

// What every thread needs, with the draft and the wait for its model kept above every page.
export const conversationModule: WebModule<'conversation'> = {
  name: 'conversation',
  needs: ['conversation.read-thread'],
  subjects: {
    types: ['threads.thread', PUBLIC_THREAD_TYPE, MESSAGE_SUBJECT_TYPE, PUBLISHED_MESSAGE_TYPE],
    name: nameConversationSubject,
  },
  watches: [
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: [PUBLISHED_MESSAGE_TYPE],
      operations: ['conversation.read-thread'],
    },
  ],
  forgets: (subject) => ({ operation: 'conversation.forget', input: { messageID: subject.id } }),
  erasingOperations: ['conversation.forget'],
  timerTriggers: ['conversation.quiet'],
  Provider: ConversationProvider,
};
