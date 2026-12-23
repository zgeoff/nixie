import { useRef } from 'react';
import type { UnsentEntry } from '../../system/unsent/types.ts';
import { collectUnshownEntries } from './collect-unshown-entries.ts';
import type { ConversationView } from './use-conversation.ts';

// The unsent messages to show below the conversation: each one until the conversation shows it.
export function useUnshownEntries(
  entries: readonly UnsentEntry[],
  conversation: Pick<ConversationView, 'status' | 'messages' | 'hasEarlier'>,
  youID: string,
): readonly UnsentEntry[] {
  const shownSince = useRef(new Map<string, number>());
  const newestAtMs = conversation.messages.at(-1)?.atMs ?? 0;

  for (const entry of entries) {
    const id = entry.message.clientActionID;

    if (entry.state !== 'sending' && entry.state !== 'waiting' && entry.state !== 'sent') {
      // it goes out only once you send it, so what shows by then came before it
      shownSince.current.delete(id);
    } else if (!shownSince.current.has(id)) {
      // the first page may hold this message, so only the time you wrote it tells
      const sinceMs =
        conversation.status === 'ready' ? newestAtMs : (entry.message.writtenAtMs ?? Infinity);

      shownSince.current.set(id, sinceMs);
    }
  }

  return collectUnshownEntries(entries, {
    messages: conversation.messages,
    hasEarlier: conversation.hasEarlier,
    youID,
    shownSince: shownSince.current,
  });
}
