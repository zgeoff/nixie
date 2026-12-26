import { useQueries, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { readAgain } from '../../../system/act/read-again.ts';
import { HELD_ACTIONS_KEY } from '../../../system/activity/constants.ts';
import { dropActionWords } from '../../../system/activity/drop-action-words.ts';
import type { ActionRecord } from '../../../system/activity/types.ts';
import { ERASED_EVENT_KIND } from '../../../system/live/constants.ts';
import { createReadBatcher } from '../../../system/live/create-read-batcher.ts';
import { useLiveFeed } from '../../../system/live/use-live-feed.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { isTurnEvent } from './is-turn-event.ts';
import { pickActionRange } from './pick-action-range.ts';
import { readThreadActions } from './read-thread-actions.ts';
import { readTurns } from './read-turns.ts';
import type { Turn, TurnWindow } from './types.ts';

export interface TurnsView {
  readonly turns: readonly Turn[];

  // what nixie recorded of each action that the tools began, by its ID
  readonly actions: ReadonlyMap<string, ActionRecord>;
  readonly isFailed: boolean;
  readonly retry: () => void;
}

const turnsKey = [...buildOperationKey('agent.turns'), 'windows'];
const newestActionsKey = [...HELD_ACTIONS_KEY, 'newest-turns'];
const earlierActionsKey = [...HELD_ACTIONS_KEY, 'earlier-turns'];

// A busy turn reads the records at most this often.
const batchDelayMs = 1000;

// The turns of each stretch of time that the page shows, oldest first, with what nixie recorded of
// their tools. The newest stretch reads again as its turns go on. The records of an earlier one read
// again while one is unfinished.
export function useTurns(windows: readonly TurnWindow[], isReady: boolean): TurnsView {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const feed = useLiveFeed();
  const newest = useRef<TurnWindow | undefined>(undefined);

  newest.current = windows.at(-1);

  const turnReads = useQueries({
    queries: windows.map((window) => ({
      queryKey: [...turnsKey, window],
      queryFn: () => readTurns(nixie, window),
      enabled: isReady,
      refetchOnWindowFocus: false,
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });

  const actionReads = useQueries({
    queries: windows.map((window, index) => {
      const range = pickActionRange(turnReads[index]?.data ?? [], window);
      const key = index === windows.length - 1 ? newestActionsKey : earlierActionsKey;

      return {
        queryKey: [...key, window, range],

        // Taking the signal before the read starts lets a page that closes cancel it, so the words it
        // holds don't wait for the read to end.
        queryFn: async (context) => {
          const signal = context.signal;
          const records = range === null ? [] : await readThreadActions(nixie, range);

          signal.throwIfAborted();

          return records;
        },
        enabled: range !== null,
        refetchOnWindowFocus: false,
        staleTime: Number.POSITIVE_INFINITY,

        // The words leave with the page, so a forget made elsewhere leaves none to come back to.
        gcTime: 0,
      };
    }),
  });

  useEffect(() => {
    const batcher = createReadBatcher({
      startTimer: nixie.startTimer,
      delayMs: batchDelayMs,
      read: () => readChangedWhenIdle(queryClient),
    });

    const stops = [
      batcher.stop,
      feed.addReader({
        operation: 'agent.turns',
        shouldRead: isTurnEvent,
        read: () => readAgain(queryClient, [...turnsKey, newest.current]),
      }),
      feed.addReader({
        operation: 'kernel.activity',
        shouldRead: () => true,
        read: (event) => {
          if (event === null) {
            return readAgain(queryClient, HELD_ACTIONS_KEY);
          }

          if (event.eventKind === ERASED_EVENT_KIND) {
            return dropActionWords(queryClient);
          }

          batcher.schedule('kernel.activity');

          return Promise.resolve(true);
        },
      }),
    ];

    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  }, [feed, nixie, queryClient]);

  // a turn that began in one stretch and ended in the next is in both
  const turns = new Map(
    turnReads.flatMap((read) => read.data ?? []).map((turn) => [turn.turnID, turn]),
  );

  const failed = [...turnReads, ...actionReads].filter((read) => read.isError);

  return {
    turns: [...turns.values()],
    actions: new Map(
      actionReads.flatMap((read) => read.data ?? []).map((record) => [record.id, record]),
    ),
    isFailed: failed.length > 0,
    retry: () => {
      for (const read of failed) {
        void read.refetch();
      }
    },
  };
}

const unfinishedResults: ReadonlySet<ActionRecord['result']> = new Set([
  'preparing',
  'asked',
  'sending',
]);

// Reads the newest records again, and the earlier ones where one still waits, such as for your answer
// to its card, or where none loaded. It waits for a read in flight to end, so a burst of events never
// cancels one.
function readChangedWhenIdle(queryClient: QueryClient): boolean {
  if (queryClient.isFetching({ queryKey: HELD_ACTIONS_KEY }) > 0) {
    return false;
  }

  const unfinished = queryClient
    .getQueriesData<readonly ActionRecord[]>({ queryKey: earlierActionsKey })
    .filter(
      ([, records]) =>
        records === undefined || records.some((record) => unfinishedResults.has(record.result)),
    );

  for (const queryKey of [newestActionsKey, ...unfinished.map(([key]) => key)]) {
    void queryClient.invalidateQueries({ queryKey });
  }

  return true;
}
