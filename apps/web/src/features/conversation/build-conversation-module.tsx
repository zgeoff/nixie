import type { AnyRoute } from '@tanstack/react-router';
import { createRoute, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { WebModule } from '../../system/modules/types.ts';
import { MESSAGE_SUBJECT_TYPE } from '../../system/subjects/constants.ts';
import { buildMessageSend } from '../../system/unsent/build-message-send.ts';
import { buildPostInput } from './build-post-input.ts';
import { ConversationProvider } from './conversation-provider.tsx';
import { Conversation } from './conversation.tsx';
import { describeConversationFile } from './describe-conversation-file.ts';
import { describeMessageForget } from './describe-message-forget.ts';
import { nameConversationSubject } from './name-conversation-subject.ts';
import { readConversationSearch } from './read-conversation-search.ts';

export interface ConversationModuleOptions {
  // Whether anything can listen to a recording now. The composer offers to attach one only then. It
  // is a hook, because the answer changes while the page is open.
  readonly useCanListen: () => boolean;
}

// The conversation, on the home page, with the draft and the wait for its model kept above every page.
export function buildConversationModule(
  options: ConversationModuleOptions,
): WebModule<'conversation'> {
  const useCanListen = options.useCanListen;

  const ConversationRoute = (): ReactNode => {
    const search = readConversationSearch(useSearch({ strict: false }));

    return <Conversation canListen={useCanListen()} linkedMessageID={search.message} />;
  };

  return {
    name: 'conversation',
    nav: [{ label: 'Conversation', to: '/', exact: true }],
    needs: ['conversation.read'],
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
    describeForget: describeMessageForget,
    describeFile: describeConversationFile,
    erasingOperations: ['conversation.forget'],
    timerTriggers: ['conversation.quiet'],
    sends: [buildMessageSend('conversation.post', buildPostInput)],
    Provider: ConversationProvider,
  };
}
