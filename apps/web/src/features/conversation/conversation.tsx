import type { ReactNode } from 'react';
import { use, useState } from 'react';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { RetryWaitContext } from './retry-wait-context.ts';
import { ThreadConversation } from './thread-conversation.tsx';
import { useConversation } from './use-conversation.ts';
import { useSharedOutbox } from './use-shared-outbox.ts';

export interface ConversationProps {
  readonly linkedMessageID?: string | undefined;
}

export function Conversation(props: ConversationProps): ReactNode {
  const [isEarlierWanted, setEarlierWanted] = useState(false);
  const conversation = useConversation(isEarlierWanted, props.linkedMessageID);
  const outbox = useSharedOutbox(conversation);
  const shownWait = use(RetryWaitContext);

  return (
    <ThreadConversation
      conversation={conversation}
      inboxID={CONVERSATION_THREAD_ID}
      linkedMessageID={props.linkedMessageID}
      onEarlierWanted={setEarlierWanted}
      outbox={outbox}
      shownWait={shownWait}
      threadID={CONVERSATION_THREAD_ID}
    />
  );
}
