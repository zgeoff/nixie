import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useParams, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { readRefusalKind } from '../../../system/act/read-refusal-kind.ts';
import type { WebModule } from '../../../system/modules/types.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import { buildMessageSend } from '../../../system/unsent/build-message-send.ts';
import { readConversationSearch } from '../read-conversation-search.ts';
import { buildCreateInput } from './build-create-input.ts';
import { buildSendInput } from './build-send-input.ts';
import { buildThreadPath } from './build-thread-path.ts';
import { NewThreadPage } from './new-thread-page.tsx';
import { ThreadPage } from './thread-page.tsx';
import { ThreadsPage } from './threads-page.tsx';

export const threadsModule: WebModule<'conversation' | 'threads'> = {
  name: 'threads',
  nav: [{ label: 'Threads', to: '/threads' }],
  needs: ['conversation.list'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/threads', component: ThreadsPage }),
    createRoute({ getParentRoute: () => root, path: '/threads/new', component: NewThreadPage }),
    createRoute({
      getParentRoute: () => root,
      path: '/threads/$threadID',
      validateSearch: readConversationSearch,
      component: ThreadRoute,
    }),
  ],
  watches: [
    {
      eventKindPrefix: 'conversation.wake-limit-changed',
      operations: ['conversation.read-wake-limit'],
    },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['conversation.wake-limit'],
      operations: ['conversation.read-wake-limit'],
    },
    {
      eventKindPrefix: 'conversation.thread-',
      operations: ['conversation.list', 'conversation.find'],
    },
    {
      eventKindPrefix: 'conversation.message-posted',
      operations: ['conversation.list', 'conversation.find'],
    },
    {
      eventKindPrefix: 'conversation.model-changed',
      operations: ['conversation.list', 'conversation.find'],
    },
    {
      eventKindPrefix: 'conversation.membership-',
      operations: ['conversation.list', 'conversation.find'],
    },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['conversation.message'],
      operations: ['conversation.list', 'conversation.find'],
    },
  ],
  sends: [
    buildMessageSend('conversation.create-thread', buildCreateInput),
    buildMessageSend('conversation.send', buildSendInput),
  ],
  linkThread: buildThreadPath,
  describeThread: async (source, read) => {
    const threadID = source.threadID;

    if (threadID === CONVERSATION_THREAD_ID) {
      return { label: 'Conversation', to: '/' };
    }

    try {
      const page = await read('conversation.read-thread', { threadID });

      return { label: page.thread.subject, to: buildThreadPath(threadID) };
    } catch (error) {
      if (readRefusalKind(error) === 'unknown-thread') {
        return null;
      }

      throw error;
    }
  },
};

function ThreadRoute(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const threadID = params['threadID'] ?? '';
  const search = readConversationSearch(useSearch({ strict: false }));

  return <ThreadPage key={threadID} linkedMessageID={search.message} threadID={threadID} />;
}
