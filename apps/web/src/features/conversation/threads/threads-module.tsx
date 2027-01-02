import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useParams, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { WebModule } from '../../../system/modules/types.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import { buildMessageSend } from '../../../system/unsent/build-message-send.ts';
import { readConversationSearch } from '../read-conversation-search.ts';
import { buildCreateInput } from './build-create-input.ts';
import { buildSendInput } from './build-send-input.ts';
import { buildThreadPath } from './build-thread-path.ts';
import { describeOrdinaryThread } from './describe-ordinary-thread.ts';
import { NewThreadPage } from './new-thread-page.tsx';
import { ThreadPage } from './thread-page.tsx';
import { ThreadSettingsPage } from './thread-settings-page.tsx';
import { ThreadSidebar } from './thread-sidebar.tsx';
import { ThreadsPage } from './threads-page.tsx';
import { WorkingThreads } from './working-threads.tsx';

export const threadsModule: WebModule<'conversation' | 'threads'> = {
  name: 'threads',
  Sidebar: ThreadSidebar,
  Glance: WorkingThreads,
  nav: [{ label: 'Threads', to: '/threads' }],
  settings: { label: 'Thread settings', to: '/thread-settings' },
  needs: ['conversation.list'],
  routes: (root: AnyRoute) => [
    createRoute({ getParentRoute: () => root, path: '/threads', component: ThreadsPage }),
    createRoute({
      getParentRoute: () => root,
      path: '/thread-settings',
      component: ThreadSettingsPage,
    }),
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
      eventKindPrefix: 'conversation.thread-heartbeat-changed',
      operations: ['conversation.read-thread'],
    },
    {
      eventKindPrefix: 'conversation.thread-renamed',
      operations: ['conversation.read-thread'],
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

      // a trigger of a whole thread can fire only while an agent there could hear it
      operations: ['conversation.list', 'conversation.find', 'threads.list-waits'],
    },
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['conversation.message', 'threads.message'],
      operations: ['conversation.list', 'conversation.find', 'conversation.read-thread'],
    },
  ],
  sends: [
    buildMessageSend('conversation.create-thread', buildCreateInput),
    buildMessageSend('conversation.send', buildSendInput),
  ],
  linkThread: buildThreadPath,
  describeThread: (source, read) => describeOrdinaryThread(source.threadID, read),
  describeFile: async (file, read) => {
    if (file.threadID === null || file.threadID === CONVERSATION_THREAD_ID) {
      return null;
    }

    const origin = await describeOrdinaryThread(file.threadID, read);

    return origin === null ? null : { ...origin, label: `From “${origin.label}”` };
  },
};

function ThreadRoute(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const threadID = params['threadID'] ?? '';
  const search = readConversationSearch(useSearch({ strict: false }));

  return <ThreadPage key={threadID} linkedMessageID={search.message} threadID={threadID} />;
}
