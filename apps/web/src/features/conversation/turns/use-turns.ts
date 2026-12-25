import { useQueries, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { readAgain } from '../../../system/act/read-again.ts';
import type { ActionRecord } from '../../../system/activity/types.ts';
import { ERASED_EVENT_KIND } from '../../../system/live/constants.ts';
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
const earlierActionsKey = ['earlier-turn-actions'];

// The turns of each stretch of time that the page shows, oldest first, with what nixie recorded of
// their tools. The newest stretch reads again as its turns go on. The records of an earlier one read
// again while one is unfinished, and after a forget, which may take their words.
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

      const key =
        index === windows.length - 1
          ? [...buildOperationKey('kernel.activity'), 'turns']
          : earlierActionsKey;

      return {
        queryKey: [...key, window, range],
        queryFn: () => (range === null ? [] : readThreadActions(nixie, range)),
        enabled: range !== null,
        refetchOnWindowFocus: false,
        staleTime: Number.POSITIVE_INFINITY,
      };
    }),
  });

  useEffect(() => {
    const stops = [
      feed.addReader({
        operation: 'agent.turns',
        shouldRead: isTurnEvent,
        read: () => readAgain(queryClient, [...turnsKey, newest.current]),
      }),
      feed.addReader({
        operation: 'kernel.activity',
        shouldRead: () => true,
        read: (event) =>
          event === null || event.eventKind === ERASED_EVENT_KIND
            ? readAgain(queryClient, earlierActionsKey)
            : readUnfinishedAgain(queryClient),
      }),
    ];

    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  }, [feed, queryClient]);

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

// Reads the earlier records again where one still waits, such as for your answer to its card, or where
// the first read is on its way and may bring one that no longer does.
async function readUnfinishedAgain(queryClient: QueryClient): Promise<boolean> {
  const unfinished = queryClient
    .getQueriesData<readonly ActionRecord[]>({ queryKey: earlierActionsKey })
    .filter(
      ([, records]) =>
        records === undefined || records.some((record) => unfinishedResults.has(record.result)),
    );

  const reads = await Promise.all(unfinished.map(([key]) => readAgain(queryClient, key)));

  return reads.every(Boolean);
}
