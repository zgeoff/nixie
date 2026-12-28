import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, redirect, useParams, useSearch } from '@tanstack/react-router';
import { isRecord } from '@zgeoff/std';
import type { ReactNode } from 'react';
import invariant from 'tiny-invariant';
import { readDone } from '../../system/act/read-done.ts';
import type { WebModule } from '../../system/modules/types.ts';
import { MESSAGE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { buildMessageSend } from '../../system/unsent/build-message-send.ts';
import { pickSendOutcome } from '../../system/unsent/pick-send-outcome.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { buildPostInput } from './build-post-input.ts';
import { ConversationProvider } from './conversation-provider.tsx';
import { Conversation } from './conversation.tsx';
import { describeConversationFile } from './describe-conversation-file.ts';
import { nameConversationSubject } from './name-conversation-subject.ts';
import { readConversationSearch } from './read-conversation-search.ts';
import { buildSendInput } from './threads/build-send-input.ts';
import { describeConversationThread } from './threads/describe-conversation-thread.ts';
import { ThreadPage } from './threads/thread-page.tsx';
import { ThreadsPage } from './threads/threads-page.tsx';

const post = buildMessageSend('conversation.post', buildPostInput);
const THREAD_READS = ['conversation.find', 'conversation.history'] as const;

// The conversation, on the home page, with the draft and the wait for its model kept above every page,
// and every thread you can open beside it.
export const conversationModule: WebModule<'conversation'> = {
  name: 'conversation',
  nav: [
    { label: 'Conversation', to: '/', exact: true },
    { label: 'Threads', to: '/threads' },
  ],
  needs: ['conversation.read'],
  watches: [
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['threads.', 'agent.', 'kernel.'],
      operations: ['agent.turns', ...THREAD_READS],
    },

    // a message, a check that begins or ends, or a card changes how a thread stands
    { eventKindPrefix: 'threads.', batch: true, operations: THREAD_READS },
    { eventKindPrefix: 'conversation.', batch: true, operations: THREAD_READS },
    { eventKindPrefix: 'agent.', batch: true, operations: THREAD_READS },
    { eventKindPrefix: 'kernel.question-', operations: THREAD_READS },
  ],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/',
      validateSearch: readConversationSearch,
      component: ConversationRoute,
    }),
    createRoute({ getParentRoute: () => root, path: '/threads', component: ThreadsPage }),
    createRoute({
      getParentRoute: () => root,
      path: '/threads/$threadID',
      validateSearch: readConversationSearch,

      // the alias of the main conversation opens the page that the conversation has of its own
      beforeLoad: (options) => {
        const params: unknown = options.params;

        if (isRecord(params) && params['threadID'] === CONVERSATION_THREAD_ID) {
          const search = readConversationSearch(options.location.search);

          redirect({ to: '/', search, replace: true, throw: true });
        }
      },
      component: ThreadRoute,
    }),
  ],
  subjects: { types: ['threads.thread', MESSAGE_SUBJECT_TYPE], name: nameConversationSubject },
  forgets: (subject) => ({ operation: 'conversation.forget', input: { messageID: subject.id } }),
  describeFile: describeConversationFile,
  erasingOperations: ['conversation.forget'],
  timerTriggers: ['conversation.quiet'],
  sends: [
    {
      ...post,
      readPosted: async (client, clientActionID) => {
        const found = await post.readPosted(client, clientActionID);

        if (found === null || found === 'forgotten') {
          return found;
        }

        const messageID = pickField(found.value, 'messageID');

        if (typeof messageID !== 'string') {
          return found;
        }

        try {
          const result = await client.act('conversation.read', { messageID });

          const messages = readDone('conversation.read', result);

          return messages.some(
            (message) => message.messageID === messageID && message.state === 'forgotten',
          )
            ? 'forgotten'
            : found;
        } catch (error) {
          const status = pickSendOutcome(error).status;

          if (status === 'signed-out' || status === 'unanswered') {
            throw error;
          }

          return 'forgotten';
        }
      },
    },
    buildMessageSend('conversation.send', buildSendInput),
  ],
  describeThread: describeConversationThread,
  Provider: ConversationProvider,
};

function ConversationRoute(): ReactNode {
  const search = readConversationSearch(useSearch({ strict: false }));

  return <Conversation linkedMessageID={search.message} />;
}

function ThreadRoute(): ReactNode {
  const params: Record<string, string | undefined> = useParams({ strict: false });
  const threadID = params['threadID'];
  const search = readConversationSearch(useSearch({ strict: false }));

  invariant(threadID !== undefined, 'the thread route names a thread');

  return <ThreadPage key={threadID} linkedMessageID={search.message} threadID={threadID} />;
}
