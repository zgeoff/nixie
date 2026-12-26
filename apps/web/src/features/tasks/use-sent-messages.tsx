import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { readAgain } from '../../system/act/read-again.ts';
import { HELD_ACTIONS_KEY } from '../../system/activity/constants.ts';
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

  // How many erases this page heard of. The lines show only what was read after the last of them, so a
  // forgotten name goes at once, also while the page holds an older read in place of one on its way.
  const [erasures, setErasures] = useState(0);
  const latestErasures = useRef(erasures);
  const isShown = threadID === CONVERSATION_THREAD_ID && sinceMs !== null;

  const read = useQuery({
    queryKey: [...sentKey, sinceMs],
    queryFn: async (context) => {
      const erasuresBefore = latestErasures.current;

      const records = await readSentActions(nixie, sinceMs ?? 0, context.signal);

      return { erasures: erasuresBefore, records };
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
              latestErasures.current += 1;

              setErasures(latestErasures.current);
            },
            read: () => readAgain(queryClient, sentKey),
          })
        : undefined,
    [feed, isShown, queryClient],
  );

  const messages =
    isShown && read.data?.erasures === erasures ? collectSentMessages(read.data.records) : [];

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
