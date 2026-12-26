import type { TimelineNote, TimelineNotes } from '../../system/modules/types.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { collectSentMessages } from './collect-sent-messages.ts';
import { SentMessageLine } from './sent-message-line.tsx';
import { useSentActions } from './use-sent-actions.ts';

// A line in the conversation for each message that the assistant sent to a task, from the oldest
// message shown on.
export function useSentMessages(threadID: string, sinceMs: number | null): TimelineNotes {
  const isShown = threadID === CONVERSATION_THREAD_ID && sinceMs !== null;
  const fromMs = isShown ? sinceMs : null;
  const read = useSentActions(threadID, fromMs);
  const messages = isShown ? collectSentMessages(read.data ?? []) : [];

  return {
    notes: messages.map((message) => ({ key: message.actionID, atMs: message.atMs })),
    isFailed: isShown && read.isError,
    retry: () => {
      void read.refetch();
    },
    render: (notes: readonly TimelineNote[]) => {
      const keys = new Set(notes.map((note) => note.key));

      return messages
        .filter((message) => keys.has(message.actionID))
        .map((message) => <SentMessageLine key={message.actionID} message={message} />);
    },
  };
}
