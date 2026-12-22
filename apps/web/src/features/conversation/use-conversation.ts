import { useQuery } from '@tanstack/react-query';
import { use, useEffect, useRef, useState } from 'react';
import { buildActQuery } from '../../system/act/build-act-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { liveFallbackMs } from '../../system/live/create-live-feed.ts';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import { useLiveUnavailable } from '../../system/live/use-live-unavailable.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { ConversationChange, LiveConversation } from './apply-conversation-change.ts';
import { applyConversationChange, emptyLiveConversation } from './apply-conversation-change.ts';
import { conversationThreadID, erasedEventKind } from './constants.ts';
import { isConversationMessage } from './is-conversation-message.ts';
import { mergeMessages } from './merge-messages.ts';
import { OpenTurnContext } from './open-turn-context.ts';
import { pickNextForgottenPage } from './pick-next-forgotten-page.ts';
import { pickRetryDelay } from './pick-retry-delay.ts';
import { readMessagesSince } from './read-messages-since.ts';
import type { EndedTurn, Message, TurnPreview } from './types.ts';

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

  // reads each message after the newest one shown, and settles once the read ends
  readonly onReadOn: () => Promise<void>;

  // drops the words of a message the API confirmed forgotten, whether or not the stream says so
  readonly onForgotten: (messageID: string) => void;
}

interface Earlier {
  readonly messages: readonly Message[];
  readonly hasEarlier: boolean | null;
  readonly isLoading: boolean;
  readonly isFailed: boolean;
}

const pageSize = 100;

// The newest page, earlier pages, and every message, forget and turn since. Each stream open and
// message event reads on from the newest message shown; each open and erasure reads which shown
// messages are forgotten, so a change made while the stream was away still shows, once.
export function useConversation(isEarlierWanted: boolean): ConversationView {
  const nixie = useNixieClient();
  const feed = useLiveFeed();
  const isLiveUnavailable = useLiveUnavailable();
  const youID = useActors().youID;
  const openTurnID = use(OpenTurnContext);

  // The page may show after the stream told of the turn, and the stream tells of it once.
  const [live, setLive] = useState<LiveConversation>(() => ({
    ...emptyLiveConversation,
    turn: openTurnID === null ? null : { turnID: openTurnID, text: '', calls: [] },
  }));

  const [earlier, setEarlier] = useState<Earlier>({
    messages: [],
    hasEarlier: null,
    isLoading: false,
    isFailed: false,
  });

  const page = useQuery({
    ...buildActQuery(nixie, 'conversation.read', { newest: true, limit: pageSize }),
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

  const refetchPage = useRef(page.refetch);
  const catchUpRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const readOnRef = useRef<() => Promise<void>>(() => Promise.resolve());

  shown.current = {
    newest: messages.at(-1)?.messageID ?? null,
    oldestAtMs: messages[0]?.atMs ?? null,
  };

  refetchPage.current = page.refetch;

  // The view listens from its first render. An event that arrives while the first page reads, or in
  // an empty conversation, reads the newest page, so its message still shows.
  useEffect(() => {
    const state = {
      isStopped: false,
      isShown: nixie.page.isShown(),
      catchUps: 0,
      endWait: (): void => {},
    };

    // A page off screen reads nothing, and a read under way starts no other. Its stream opens again
    // once it shows, which catches it up.
    const isOnScreen = (): boolean => !state.isStopped && state.isShown;

    const apply = (change: ConversationChange): void => {
      if (!state.isStopped) {
        setLive((current) => applyConversationChange(current, change, shown.current.newest));
      }
    };

    const catchUpMessages = async (isWanted: () => boolean): Promise<void> => {
      const read = await readMessagesSince(
        shown.current.newest,
        pageSize,
        (input) => runRead(nixie, 'conversation.read', input),
        isWanted,
      );

      apply({ kind: 'read', messages: read, youID });
    };

    const readForgotten = async (isWanted: () => boolean): Promise<void> => {
      const oldestAtMs = shown.current.oldestAtMs;

      if (oldestAtMs === null) {
        return;
      }

      let before: string | null | undefined;

      while (before !== null && isWanted()) {
        const input =
          before === undefined
            ? ({ forgotten: true, newest: true, limit: pageSize } as const)
            : ({ forgotten: true, beforeMessageID: before, limit: pageSize } as const);

        const read = await runRead(nixie, 'conversation.read', input);

        apply({ kind: 'forgotten', messageIDs: read.map((message) => message.messageID) });

        before = pickNextForgottenPage(read, pageSize, oldestAtMs);
      }
    };

    // A read that fails reads the newest page again, which holds any message it missed unless
    // more than a page arrived while the stream was away. Answers whether the read itself went well.
    const runSafely = async (
      read: (isWanted: () => boolean) => Promise<void>,
      isWanted: () => boolean,
    ): Promise<boolean> => {
      if (!isWanted()) {
        return false;
      }

      try {
        await read(isWanted);

        return true;
      } catch {
        if (isWanted()) {
          await refetchPage.current();
        }

        return false;
      }
    };

    const waitForRetry = (failures: number): Promise<void> =>
      new Promise((resolve) => {
        const stop = nixie.startTimer(resolve, pickRetryDelay(failures));

        state.endWait = () => {
          stop();
          resolve();
        };
      });

    // Tries until both reads go well, because the page stays marked as catching up until it knows
    // each forgotten message. A later catch-up, a hide or the end of the view ends it.
    const runCatchUp = async (): Promise<void> => {
      state.endWait();

      state.catchUps += 1;

      const catchUp = state.catchUps;
      const isCurrent = (): boolean => isOnScreen() && catchUp === state.catchUps;
      let failures = 0;

      while (isCurrent()) {
        const hasMessages = await runSafely(catchUpMessages, isCurrent);
        const hasForgotten = await runSafely(readForgotten, isCurrent);

        if (hasMessages && hasForgotten) {
          return;
        }

        failures += 1;

        if (isCurrent()) {
          await waitForRetry(failures);
        }
      }
    };

    const readOn = async (): Promise<void> => {
      await runSafely(catchUpMessages, isOnScreen);
    };

    catchUpRef.current = runCatchUp;
    readOnRef.current = readOn;

    const stopPage = nixie.page.subscribe((isShown) => {
      state.isShown = isShown;

      if (!isShown) {
        state.catchUps += 1;

        state.endWait();
      }
    });

    // A view that ended has nothing old to show, so its failed read needs no other try.
    const unsubscribe = feed.subscribe(async (event) => {
      if (event.kind === 'opened') {
        apply({ kind: 'opened' });

        await runCatchUp();
      } else if (event.kind === 'preview') {
        if (event.preview.threadID === conversationThreadID) {
          apply({ kind: 'preview', preview: event.preview });
        }
      } else if (isConversationMessage(event.event)) {
        const hasMessages = await runSafely(catchUpMessages, isOnScreen);

        return hasMessages || state.isStopped;
      } else if (event.event.eventKind === erasedEventKind) {
        const hasForgotten = await runSafely(readForgotten, isOnScreen);

        return hasForgotten || state.isStopped;
      }

      return true;
    });

    return () => {
      state.isStopped = true;

      state.endWait();

      stopPage();
      unsubscribe();
    };
  }, [feed, nixie, youID]);

  // With no stream, the view catches up from its newest message each period instead.
  useEffect(() => {
    const state = { stop: (): void => {} };

    const arm = (): void => {
      state.stop = nixie.startTimer(() => {
        void catchUpRef.current();
        arm();
      }, liveFallbackMs);
    };

    if (isLiveUnavailable) {
      arm();
    }

    return () => {
      state.stop();
    };
  }, [isLiveUnavailable, nixie]);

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
