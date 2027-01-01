import { useState } from 'react';
import { pickPostedMessageID } from './pick-posted-message-id.ts';
import type { Message } from './types.ts';
import type { Outbox } from './use-outbox.ts';

export function usePendingMessages(
  messages: readonly Message[],
  erasedIDs: readonly string[] | undefined,
  outbox: Outbox,
) {
  const [savedIDs, setSavedIDs] = useState<ReadonlySet<string>>(() => new Set());

  const currentIDs = [
    ...(erasedIDs ?? []),
    ...messages.flatMap((message) =>
      message.sourceMessageID === undefined
        ? [message.messageID]
        : [message.messageID, message.sourceMessageID],
    ),
  ];

  // Refreshing a full page drops its oldest messages while the tab still holds their drafts.
  if (currentIDs.some((id) => !savedIDs.has(id))) {
    setSavedIDs(new Set([...savedIDs, ...currentIDs]));
  }

  const pendingEntries = outbox.entries.filter((entry) => {
    const messageID = pickPostedMessageID(entry);

    return messageID === null || !savedIDs.has(messageID);
  });

  const sentMessageID = outbox.sentMessageID;

  const hasLeftPage =
    sentMessageID !== null && savedIDs.has(sentMessageID) && !currentIDs.includes(sentMessageID);

  return { savedIDs, pendingEntries, sentMessageID: hasLeftPage ? null : sentMessageID };
}
