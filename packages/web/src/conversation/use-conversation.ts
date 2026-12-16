import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { liveFallbackMs } from '../live/create-live-feed.ts';
import { useLiveFeed } from '../live/use-live-feed.ts';
import { useLiveUnavailable } from '../live/use-live-unavailable.ts';
import type { Message } from '../types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import type { EndedTurn, LiveConversation, TurnPreview } from './apply-live-event.ts';
import { applyLiveEvent, emptyLiveConversation } from './apply-live-event.ts';
import { mergeMessages } from './merge-messages.ts';

export interface ConversationView {
  readonly status: 'pending' | 'failed' | 'ready';
  readonly messages: readonly Message[];
  readonly turn: TurnPreview | null;
  readonly endedTurns: readonly EndedTurn[];
  readonly isLiveUnavailable: boolean;
  readonly hasEarlier: boolean;
  readonly isEarlierLoading: boolean;
  readonly isEarlierFailed: boolean;
  readonly onEarlierRetry: () => void;
  readonly onReloadRetry: () => void;

  // drops the words of a message the API confirmed forgotten, whether or not the stream says so
  readonly onForgotten: (messageID: string) => void;
}

interface Earlier {
  readonly messages: readonly Message[];
  readonly hasEarlier: boolean | null;
  readonly isLoading: boolean;
  readonly isFailed: boolean;
}

const catchUpLimit = 200;

// The newest page, the earlier pages the owner scrolled to, and every message, forget and turn the
// stream sent since. Each open of the stream catches up from the newest message shown, so a
// message committed while the stream was away still shows, once.
export function useConversation(isEarlierWanted: boolean): ConversationView {
  const nixie = useNixieClient();
  const feed = useLiveFeed();
  const isLiveUnavailable = useLiveUnavailable();
  const [live, setLive] = useState<LiveConversation>(emptyLiveConversation);

  const [earlier, setEarlier] = useState<Earlier>({
    messages: [],
    hasEarlier: null,
    isLoading: false,
    isFailed: false,
  });

  const page = useQuery({
    ...nixie.queryUtils.conversation.read.queryOptions({ input: {} }),
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,

    // The live messages leave with the view, so a view that comes back reads the newest page again.
    gcTime: 0,
  });

  const messages = mergeMessages(
    [...earlier.messages, ...(page.data?.messages ?? [])],
    live.messages,
    live.forgottenIDs,
  );

  const newest = useRef<string | null>(null);
  const refetchPage = useRef(page.refetch);
  const catchUpRef = useRef<() => Promise<void>>(async () => {});

  newest.current = messages.at(-1)?.messageID ?? null;
  refetchPage.current = page.refetch;

  // The view listens from its first render, so an event that arrives while the page reads is kept.
  useEffect(() => {
    const state = { isStopped: false };

    const catchUp = async (): Promise<void> => {
      let after = newest.current;

      while (after !== null && !state.isStopped) {
        const read = await nixie.client.conversation.read({ after, limit: catchUpLimit });

        if (state.isStopped) {
          return;
        }

        setLive((current) =>
          read.messages.reduce(
            (next, message) => applyLiveEvent(next, { kind: 'message', message }, null),
            current,
          ),
        );

        after =
          read.messages.length < catchUpLimit ? null : (read.messages.at(-1)?.messageID ?? null);
      }
    };

    // A catch-up that fails reads the newest page again, which holds any message it missed
    // unless more than a page arrived while the stream was away.
    const runCatchUp = async (): Promise<void> => {
      try {
        await catchUp();
      } catch {
        await refetchPage.current();
      }
    };

    catchUpRef.current = runCatchUp;

    const unsubscribe = feed.subscribe((event) => {
      if (event.kind === 'opened') {
        void runCatchUp();

        return;
      }

      setLive((current) => applyLiveEvent(current, event, newest.current));
    });

    return () => {
      state.isStopped = true;

      unsubscribe();
    };
  }, [feed, nixie.client]);

  // With no stream, the view catches up from its newest message each period instead.
  useEffect(() => {
    if (!isLiveUnavailable) {
      return;
    }

    const state = { stop: (): void => {} };

    const arm = (): void => {
      state.stop = nixie.startTimer(() => {
        void catchUpRef.current();
        arm();
      }, liveFallbackMs);
    };

    arm();

    return () => {
      state.stop();
    };
  }, [isLiveUnavailable, nixie]);

  const hasEarlier = earlier.hasEarlier ?? page.data?.hasEarlier ?? false;
  const oldest = messages[0]?.messageID;

  const readEarlier = async (): Promise<void> => {
    if (oldest === undefined) {
      return;
    }

    setEarlier((current) => ({ ...current, isLoading: true, isFailed: false }));

    try {
      const read = await nixie.client.conversation.read({ before: oldest });

      setEarlier((current) => ({
        messages: [...read.messages, ...current.messages],
        hasEarlier: read.hasEarlier,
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
  const isLoadWanted = isEarlierWanted && hasEarlier && !earlier.isLoading && !earlier.isFailed;
  const loadRef = useRef(loadEarlier);

  loadRef.current = loadEarlier;

  useEffect(() => {
    if (isLoadWanted) {
      loadRef.current();
    }
  }, [isLoadWanted, oldest]);

  return {
    status: pickStatus(page),
    messages,
    turn: live.turn,
    endedTurns: live.endedTurns,
    isLiveUnavailable,
    hasEarlier,
    isEarlierLoading: earlier.isLoading,
    isEarlierFailed: earlier.isFailed,
    onEarlierRetry: loadEarlier,
    onReloadRetry: () => {
      void page.refetch();
    },
    onForgotten: (messageID) => {
      setLive((current) => applyLiveEvent(current, { kind: 'forgotten', messageID }, null));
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
