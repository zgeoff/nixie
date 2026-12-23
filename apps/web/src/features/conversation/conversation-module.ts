import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { ConversationProvider } from './conversation-provider.tsx';
import { Conversation } from './conversation.tsx';
import { nameConversationSubject } from './name-conversation-subject.ts';

// The conversation, on the home page, with the outbox and the wait for its model kept above every page.
export const conversationModule: WebModule = {
  name: 'conversation',
  nav: [{ label: 'Conversation', to: '/', exact: true }],
  needs: ['conversation.read'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/', component: Conversation }),
  ],
  subjects: { types: ['threads.thread'], name: nameConversationSubject },
  erasingOperations: ['conversation.forget'],
  Provider: ConversationProvider,
};
