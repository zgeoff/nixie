import { use, useEffect, useState } from 'react';
import invariant from 'tiny-invariant';
import { OutboxContext } from './outbox-context.ts';
import { pickPostedMessageID } from './pick-posted-message-id.ts';
import type { ConversationView } from './use-conversation.ts';
import type { Outbox } from './use-outbox.ts';

export function useSharedOutbox(conversation: ConversationView): Outbox {
  const outbox = use(OutboxContext);

  invariant(outbox, 'an OutboxProvider wraps every page');

  const isShown = outbox.isShown;

  useEffect(() => {
    isShown.current = true;

    return () => {
      isShown.current = false;
    };
  }, [isShown]);

  const [previous] = useState(
    () => new WeakSet(outbox.entries.filter((entry) => entry.state === 'sent')),
  );

  useEffect(() => {
    const posted = new Set(outbox.entries.map(pickPostedMessageID));

    for (const message of conversation.messages) {
      if (message.state === 'forgotten' && posted.has(message.messageID)) {
        outbox.lookAgain(message.messageID);
      }
    }
  }, [conversation.messages, outbox]);

  if (conversation.status !== 'ready' || !conversation.hasEarlier) {
    return outbox;
  }

  const shown = new Set(conversation.messages.map((message) => message.messageID));

  const entries = outbox.entries.filter((entry) => {
    const id = pickPostedMessageID(entry);

    return !previous.has(entry) || id === null || shown.has(id);
  });

  return {
    ...outbox,
    entries,
    sentMessageID: entries.some((entry) => pickPostedMessageID(entry) === outbox.sentMessageID)
      ? outbox.sentMessageID
      : null,
  };
}
