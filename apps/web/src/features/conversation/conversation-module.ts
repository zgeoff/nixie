import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { MESSAGE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import { buildMessageSend } from '../../system/unsent/build-message-send.ts';
import { buildPostInput } from './build-post-input.ts';
import { ConversationProvider } from './conversation-provider.tsx';
import { Conversation } from './conversation.tsx';
import { describeConversationFile } from './describe-conversation-file.ts';
import { describeMessageForget } from './describe-message-forget.ts';
import { nameConversationSubject } from './name-conversation-subject.ts';

// The conversation, on the home page, with the draft and the wait for its model kept above every page.
export const conversationModule: WebModule<'conversation'> = {
  name: 'conversation',
  nav: [{ label: 'Conversation', to: '/', exact: true }],
  needs: ['conversation.read'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/', component: Conversation }),
  ],
  subjects: { types: ['threads.thread', MESSAGE_SUBJECT_TYPE], name: nameConversationSubject },
  forgets: (subject) => ({ operation: 'conversation.forget', input: { messageID: subject.id } }),
  describeForget: describeMessageForget,
  describeFile: describeConversationFile,
  erasingOperations: ['conversation.forget'],
  sends: [buildMessageSend('conversation.post', buildPostInput)],
  Provider: ConversationProvider,
};
