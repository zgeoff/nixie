import type { AnyRoute } from '@tanstack/react-router';
import { createRoute } from '@tanstack/react-router';
import type { WebModule } from '../../system/modules/types.ts';
import { Conversation } from './conversation.tsx';
import { OutboxProvider } from './outbox-provider.tsx';

// The conversation, on the home page, with the outbox kept above every page.
export const conversationModule: WebModule = {
  name: 'conversation',
  nav: [{ label: 'Conversation', to: '/', exact: true }],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/', component: Conversation }),
  ],
  erasingOperations: ['conversation.forget'],
  Provider: OutboxProvider,
};
