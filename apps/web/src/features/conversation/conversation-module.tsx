import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { readDone } from '../../system/act/read-done.ts';
import type { WebModule } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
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
import { ThreadPage } from './threads/thread-page.tsx';

const post = buildMessageSend('conversation.post', buildPostInput);

// The conversation, on the home page, with the draft and the wait for its model kept above every page.
export const conversationModule: WebModule<'conversation'> = {
  name: 'conversation',
  nav: [{ label: 'Conversation', to: '/', exact: true }],
  needs: ['conversation.read'],
  watches: [
    {
      eventKindPrefix: 'events.erased',
      subjectPrefixes: ['agent.thread'],
      operations: ['agent.turns'],
    },
  ],
  routes: (root: AnyRoute) => [
    createRoute({
      getParentRoute: () => root,
      path: '/',
      validateSearch: readConversationSearch,
      component: ConversationRoute,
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
  ],
  Provider: ConversationProvider,
};

function ConversationRoute(): ReactNode {
  const search = readConversationSearch(useSearch({ strict: false }));
  const hasThreads = useWebModules().some((module) => module.name === 'threads');

  return hasThreads ? (
    <ThreadPage linkedMessageID={search.message} threadID={CONVERSATION_THREAD_ID} />
  ) : (
    <Conversation linkedMessageID={search.message} />
  );
}
