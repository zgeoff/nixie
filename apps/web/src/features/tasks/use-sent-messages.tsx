import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { readAgain } from '../../system/act/read-again.ts';
import { HELD_ACTIONS_KEY } from '../../system/activity/constants.ts';
import type { ActionRecord } from '../../system/activity/types.ts';
import { ERASED_EVENT_KIND } from '../../system/live/constants.ts';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import type { TimelineNote, TimelineNotes } from '../../system/modules/types.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { collectSentMessages } from './collect-sent-messages.ts';
import { readSentActions } from './read-sent-actions.ts';
import { SentMessageLine } from './sent-message-line.tsx';

const sentKey = [...HELD_ACTIONS_KEY, 'sent-messages'];

// What a message to a task writes: one on the task's thread, or one kept for its next start.
const sentEventKinds: ReadonlySet<string> = new Set(['threads.delivered', 'tasks.message-kept']);

// A line in the conversation for each message that the assistant sent to a task, from the oldest
// message shown on.
export function useSentMessages(threadID: string, sinceMs: number | null): TimelineNotes {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const feed = useLiveFeed();
  const isShown = threadID === CONVERSATION_THREAD_ID && sinceMs !== null;

  const read = useQuery({
    queryKey: [...sentKey, sinceMs],

    // Taking the signal before the read starts lets a page that closes cancel it, so the words it
    // holds don't wait for the read to end.
    queryFn: async (context) => {
      const signal = context.signal;

      const records = await readSentActions(nixie, sinceMs ?? 0);

      signal.throwIfAborted();

      return records;
    },
    enabled: isShown,

    // The lines stay while the page reads for the earlier messages that it just loaded.
    placeholderData: (previous) => previous,
    refetchOnWindowFocus: false,
    staleTime: Number.POSITIVE_INFINITY,

    // The words leave with the page, so a forget made elsewhere leaves none to come back to.
    gcTime: 0,
  });

  useEffect(
    () =>
      isShown
        ? feed.addReader({
            operation: 'kernel.activity',
            shouldRead: (event) =>
              sentEventKinds.has(event.eventKind) || event.eventKind === ERASED_EVENT_KIND,
            dropErased: () => {
              queryClient.setQueriesData<readonly ActionRecord[]>(
                { queryKey: sentKey },
                (records) => records?.map((record) => ({ ...record, summary: null })),
              );
            },
            read: () => readAgain(queryClient, sentKey),
          })
        : undefined,
    [feed, isShown, queryClient],
  );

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
