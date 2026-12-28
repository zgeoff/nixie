import { useQuery, useQueryClient } from '@tanstack/react-query';
import { use, useEffect, useRef, useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { readAgain } from '../../system/act/read-again.ts';
import { runRead } from '../../system/act/run-read.ts';
import { ERASED_EVENT_KIND } from '../../system/live/constants.ts';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import { useLiveUnavailable } from '../../system/live/use-live-unavailable.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { ConversationChange, LiveConversation } from './apply-conversation-change.ts';
import { applyConversationChange, emptyLiveConversation } from './apply-conversation-change.ts';
import { dropReplies } from './drop-replies.ts';
import { isConversationMessage } from './is-conversation-message.ts';
import { mergeMessages } from './merge-messages.ts';
import { OpenTurnContext } from './open-turn-context.ts';
import { pickNextForgottenPage } from './pick-next-forgotten-page.ts';
import { readMessagesSince } from './read-messages-since.ts';
import type { EndedTurn, Message, TurnPreview } from './types.ts';

export interface ConversationView {
  readonly status: 'pending' | 'failed' | 'ready';
  readonly messages: readonly Message[];
  readonly replies: LiveConversation['replies'];
  readonly turn: TurnPreview | null;
  readonly endedTurns: readonly EndedTurn[];
  readonly isLiveUnavailable: boolean;
  readonly hasEarlier: boolean;

  // when the first message of each page read so far was sent, oldest first
  readonly pageStarts: readonly number[];
  readonly isEarlierLoading: boolean;
  readonly isEarlierFailed: boolean;
  readonly onEarlierRetry: () => void;
  readonly onReloadRetry: () => void;

  // reads each message after the newest one shown, and settles once the read ends
  readonly onReadOn: () => Promise<void>;

  // drops the words of a message the API confirmed forgotten, whether or not the stream says so
  readonly onForgotten: (messageID: string) => void;
}

interface Earlier {
  readonly messages: readonly Message[];
  readonly pageStarts: readonly number[];
  readonly hasEarlier: boolean | null;
  readonly isLoading: boolean;
  readonly isFailed: boolean;
}

const pageSize = 100;

// The page reads new messages as they arrive. After a disconnect it also checks the
// messages already shown for any erasures it missed.
export function useConversation(
  isEarlierWanted: boolean,
  linkedMessageID?: string,
): ConversationView {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const feed = useLiveFeed();
  const isLiveUnavailable = useLiveUnavailable();
  const openTurnID = use(OpenTurnContext);

  const newestPage = buildOperationQuery(nixie, 'conversation.read', {
    newest: true,
    limit: pageSize,
  });

  // The page may show after the stream told of the turn, and the stream tells of it once.
  const [live, setLive] = useState<LiveConversation>(() => ({
    ...emptyLiveConversation,
    turn: openTurnID === null ? null : { turnID: openTurnID, text: '', calls: [] },
  }));

  const [earlier, setEarlier] = useState<Earlier>({
    messages: [],
    pageStarts: [],
    hasEarlier: null,
    isLoading: false,
    isFailed: false,
  });

  const page = useQuery({
    ...newestPage,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,

    // The caught-up messages leave with the view, so a view that comes back reads the newest page.
    gcTime: 0,
  });

  const messages = mergeMessages(
    [...earlier.messages, ...(page.data ?? [])],
    live.messages,
    live.forgottenIDs,
  );

  const shown = useRef<{ newest: string | null; oldestAtMs: number | null }>({
    newest: null,
    oldestAtMs: null,
  });

  // A first read on its way may hold the state from before the change, so this one takes its place.
  const readPageAgain = useRef(() => readAgain(queryClient, newestPage.queryKey));
  const readOnRef = useRef<() => Promise<void>>(() => Promise.resolve());

  shown.current = {
    newest: messages.at(-1)?.messageID ?? null,
    oldestAtMs: messages[0]?.atMs ?? null,
  };

  // The view listens from its first render. An event that arrives while the first page reads, or in
  // an empty conversation, reads the newest page, so its message still shows.
  useEffect(() => {
    const state = { isStopped: false, round: 0 };

    const starts = new Map<string, string | null>();

    const apply = (change: ConversationChange): void => {
      if (!state.isStopped) {
        let newest = shown.current.newest;

        if (change.kind === 'opened') {
          starts.clear();
        } else if (change.kind === 'preview') {
          const preview = change.preview;

          if (preview.kind === 'turn-started') {
            starts.set(preview.turnID, newest);
          } else if (preview.kind === 'turn-ended') {
            newest = starts.get(preview.turnID) ?? null;

            starts.delete(preview.turnID);
          }
        }

        setLive((current) => applyConversationChange(current, change, newest));
      }
    };

    const catchUpMessages = async (isWanted: () => boolean, reopened = false): Promise<void> => {
      const round = state.round;

      const read = await readMessagesSince(
        shown.current.newest,
        pageSize,
        (input) => runRead(nixie, 'conversation.read', input),
        isWanted,
      );

      apply({
        kind: 'read',
        messages: read,
        reopened: reopened && round === state.round && isWanted(),
      });
    };

    const readForgotten = async (isWanted: () => boolean): Promise<void> => {
      const oldestAtMs = shown.current.oldestAtMs;
      let before: string | null | undefined;

      while (before !== null && isWanted()) {
        const input =
          before === undefined
            ? ({ forgotten: true, newest: true, limit: pageSize } as const)
            : ({ forgotten: true, beforeMessageID: before, limit: pageSize } as const);

        const read = await runRead(nixie, 'conversation.read', input);

        apply({ kind: 'forgotten', messageIDs: read.map((message) => message.messageID) });

        // With nothing shown yet, the first page may land with words from before the forget. It is as
        // long as this one, so this one names each of its messages that is forgotten.
        before = oldestAtMs === null ? null : pickNextForgottenPage(read, pageSize, oldestAtMs);
      }
    };

    // A read that fails reads the newest page again, which holds any message it missed unless
    // more than a page arrived while the stream was away. Answers whether the read itself went well.
    const runSafely = async (
      read: (isWanted: () => boolean) => Promise<void>,
      signal?: AbortSignal,
    ): Promise<boolean> => {
      const isWanted = (): boolean => !state.isStopped && signal?.aborted !== true;

      try {
        await read(isWanted);

        return true;
      } catch {
        if (isWanted()) {
          await readPageAgain.current();
        }

        return false;
      }
    };

    readOnRef.current = async () => {
      await runSafely(catchUpMessages);
    };

    const stops = [
      feed.addReader({
        operation: 'conversation.read',
        shouldRead: isConversationMessage,
        dropOld: () => {
          state.round += 1;
        },
        read: (event, signal) =>
          runSafely((wanted) => catchUpMessages(wanted, event === null), signal),
      }),
      feed.addReader({
        operation: 'conversation.read',

        // Catch up on reconnect. While connected, the event already identifies the message.
        shouldRead: () => false,
        read: (_event, signal) => runSafely(readForgotten, signal),
      }),
      feed.subscribe((event) => {
        if (event.kind === 'opened') {
          apply({ kind: 'opened' });
        } else if (
          event.kind === 'event' &&
          (event.event.eventKind === ERASED_EVENT_KIND || event.event.erased) &&
          event.event.subject.type === 'threads.message'
        ) {
          apply({ kind: 'forgotten', messageIDs: [event.event.subject.id] });
        } else if (
          event.kind === 'event' &&
          event.event.eventKind === 'threads.said' &&
          isConversationMessage(event.event)
        ) {
          apply({ kind: 'said', messageID: event.event.subject.id, erased: event.event.erased });
        } else if (event.kind === 'preview' && event.preview.threadID === CONVERSATION_THREAD_ID) {
          apply({ kind: 'preview', preview: event.preview });
        }
      }),
    ];

    return () => {
      state.isStopped = true;

      for (const stop of stops) {
        stop();
      }
    };
  }, [feed, nixie]);

  const hasEarlier = earlier.hasEarlier ?? (page.data?.length ?? 0) >= pageSize;
  const oldest = messages[0]?.messageID;

  const readEarlier = async (): Promise<void> => {
    if (oldest === undefined) {
      return;
    }

    setEarlier((current) => ({ ...current, isLoading: true, isFailed: false }));

    try {
      const read = await runRead(nixie, 'conversation.read', {
        beforeMessageID: oldest,
        limit: pageSize,
      });

      setEarlier((current) => ({
        messages: [...read, ...current.messages],
        pageStarts: [...read.slice(0, 1).map((message) => message.atMs), ...current.pageStarts],
        hasEarlier: read.length >= pageSize,
        isLoading: false,
        isFailed: false,
      }));
    } catch {
      setEarlier((current) => ({ ...current, isLoading: false, isFailed: true }));
    }
  };

  const loadEarlier = (): void => {
    void readEarlier();
  };

  // The owner's view loads one page at a time, for as long as the list leaves the view's top showing.
  // A failed page waits for the owner's retry.
  const isLinkWanted =
    linkedMessageID !== undefined &&
    page.isSuccess &&
    !messages.some((message) => message.messageID === linkedMessageID);

  const isLoadWanted =
    (isEarlierWanted || isLinkWanted) && hasEarlier && !earlier.isLoading && !earlier.isFailed;

  const loadRef = useRef(loadEarlier);

  loadRef.current = loadEarlier;

  useEffect(() => {
    if (isLoadWanted) {
      loadRef.current();
    }
  }, [isLoadWanted, oldest]);

  const visible = dropReplies(live, new Set(messages.map((message) => message.messageID)));

  return {
    status: pickStatus(page),
    messages,
    replies: visible.replies,
    turn: visible.turn,
    endedTurns: visible.endedTurns,
    isLiveUnavailable,
    hasEarlier,
    pageStarts: [
      ...earlier.pageStarts,
      ...(page.data ?? []).slice(0, 1).map((message) => message.atMs),
    ],
    isEarlierLoading: earlier.isLoading,
    isEarlierFailed: earlier.isFailed,
    onEarlierRetry: loadEarlier,
    onReloadRetry: () => {
      void page.refetch();
    },
    onReadOn: () => readOnRef.current(),
    onForgotten: (messageID) => {
      setLive((current) =>
        applyConversationChange(current, { kind: 'forgotten', messageIDs: [messageID] }, null),
      );
    },
  };
}

interface PageState {
  readonly isPending: boolean;
  readonly isError: boolean;
}

function pickStatus(page: PageState): ConversationView['status'] {
  if (page.isPending) {
    return 'pending';
  }

  return page.isError ? 'failed' : 'ready';
}
