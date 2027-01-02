import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { readAgain } from '../../../system/act/read-again.ts';
import { runRead } from '../../../system/act/run-read.ts';
import { HELD_ACTIONS_KEY } from '../../../system/activity/constants.ts';
import { dropActionWords } from '../../../system/activity/drop-action-words.ts';
import type { ActionRecord } from '../../../system/activity/types.ts';
import { ERASED_EVENT_KIND } from '../../../system/live/constants.ts';
import { createReadBatcher } from '../../../system/live/create-read-batcher.ts';
import { useLiveFeed } from '../../../system/live/use-live-feed.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { InboxID, NixieClient, WireEvent } from '../../../system/types.ts';
import { pickField } from '../../../system/utils/pick-field.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { pickActionRange } from './pick-action-range.ts';
import { readThreadActions } from './read-thread-actions.ts';
import { readTurns } from './read-turns.ts';
import type { Turn, TurnWindow } from './types.ts';

interface Stop {
  readonly id: string;
  readonly atMs: number;
  readonly text: string;
}

export interface TurnsView {
  readonly stops: readonly Stop[];
  readonly turns: readonly Turn[];
  readonly inboxes: ReadonlyMap<string, string>;

  // what nixie recorded of each action that the tools began, by its ID
  readonly actions: ReadonlyMap<string, ActionRecord>;
  readonly isFailed: boolean;
  readonly retry: () => void;
}

const stopsKey = [...buildOperationKey('kernel.activity'), 'stops'];
const turnsKey = [...buildOperationKey('agent.turns'), 'windows'];
const turnActionsKey = [...HELD_ACTIONS_KEY, 'turns'];
const newestActionsKey = [...turnActionsKey, 'newest'];
const earlierActionsKey = [...turnActionsKey, 'earlier'];

// A busy turn reads the records at most this often.
const batchDelayMs = 1000;

// The turns of each stretch of time that the page shows, oldest first, with what nixie recorded of
// their tools. The newest stretch reads again as its turns go on. The records of an earlier one read
// again while one is unfinished.
export function useTurns(
  windows: readonly TurnWindow[],
  isReady: boolean,
  threadID: string,

  // the inbox of each agent of the thread, those that left included
  inboxIDs: readonly InboxID[],
): TurnsView {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const feed = useLiveFeed();
  const newest = useRef<TurnWindow | undefined>(undefined);

  newest.current = windows.at(-1);

  const sinceMs = windows[0]?.sinceMs;

  const history = useQuery({
    queryKey: [...stopsKey, threadID, inboxIDs, sinceMs],
    queryFn: () => readStops(nixie, { threadID, inboxIDs, sinceMs }),
    meta: { hasLiveReader: true },
    gcTime: 0,
    enabled: isReady,
    refetchOnWindowFocus: false,
  });

  const reads = inboxIDs.flatMap((inboxID) =>
    windows.map((window, index) => ({ inboxID, window, isNewest: index === windows.length - 1 })),
  );

  const turnReads = useQueries({
    queries: reads.map((read) => ({
      queryKey: [...turnsKey, read.inboxID, read.window],
      queryFn: async (context) => {
        const signal = context.signal;

        const turns = await readTurns(nixie, read.window, read.inboxID);

        signal.throwIfAborted();

        return turns;
      },
      meta: { hasLiveReader: true },
      gcTime: 0,
      enabled: isReady,
      refetchOnWindowFocus: false,
      staleTime: Number.POSITIVE_INFINITY,
    })),
  });

  const actionReads = useQueries({
    queries: reads.map((read, index) => {
      const range = pickActionRange(turnReads[index]?.data ?? [], read.window);
      const key = read.isNewest ? newestActionsKey : earlierActionsKey;

      return {
        queryKey: [...key, read.inboxID, read.window, range],

        // Taking the signal before the read starts lets a page that closes cancel it, so the words it
        // holds don't wait for the read to end.
        queryFn: async (context) => {
          const signal = context.signal;
          const records = range === null ? [] : await readThreadActions(nixie, range, read.inboxID);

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

    const pickTurnKey = (inboxID: string, event: WireEvent | null) =>
      event === null || event.eventKind === ERASED_EVENT_KIND
        ? [...turnsKey, inboxID]
        : [...turnsKey, inboxID, newest.current];

    const stops = [
      batcher.stop,
      feed.addReader({
        operation: 'kernel.activity',
        shouldRead: (event) =>
          event.eventKind === 'conversation.stopped' ||
          (event.eventKind === ERASED_EVENT_KIND && event.subject.type.startsWith('kernel.')),
        shouldBatch: (event) => event.eventKind !== 'conversation.stopped',
        isReading: () => queryClient.isFetching({ queryKey: stopsKey, type: 'active' }) > 0,
        read: () => readAgain(queryClient, stopsKey),
      }),
      ...inboxIDs.map((inboxID) =>
        feed.addReader({
          operation: 'agent.turns',
          shouldRead: (event) =>
            (event.eventKind === ERASED_EVENT_KIND &&
              event.subject.type === 'agent.thread' &&
              event.subject.id === inboxID) ||
            (event.subject.id === inboxID && event.eventKind.startsWith('agent.')),
          shouldBatch: () => true,
          isReading: (event) =>
            queryClient.isFetching({ queryKey: pickTurnKey(inboxID, event), type: 'active' }) > 0,
          read: (event) => readAgain(queryClient, pickTurnKey(inboxID, event)),
        }),
      ),
      feed.addReader({
        operation: 'kernel.activity',
        shouldRead: (event) =>
          event.eventKind === ERASED_EVENT_KIND
            ? event.subject.type === 'kernel.action'
            : event.eventKind.startsWith('kernel.'),
        read: (event) => {
          if (event === null) {
            return readAgain(queryClient, turnActionsKey);
          }

          if (event.eventKind === ERASED_EVENT_KIND) {
            return dropActionWords(queryClient, event.subject.id, turnActionsKey);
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
  }, [feed, nixie, queryClient, inboxIDs]);

  // a turn that began in one stretch and ended in the next is in both
  const turns = new Map(
    turnReads.flatMap((read) => read.data ?? []).map((turn) => [turn.turnID, turn]),
  );

  const inboxes = new Map(
    reads.flatMap((read, index) =>
      (turnReads[index]?.data ?? []).map((turn) => [turn.turnID, read.inboxID] as const),
    ),
  );

  const failed = [history, ...turnReads, ...actionReads].filter((read) => read.isError);

  return {
    stops: history.data ?? [],
    turns: [...turns.values()].toSorted((first, second) => first.startedAtMs - second.startedAtMs),
    inboxes,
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

interface StopRead {
  readonly threadID: string;
  readonly inboxIDs: readonly InboxID[];
  readonly sinceMs: number | undefined;
}

// The words that nixie describes a cancel of queued sends with, which stops no turn.
const CANCEL_WORDS = 'Cancel queued sends in the conversation';

// The stops and cancels of the thread. The activity can't be read by thread, so each one's input
// names its own.
async function readStops(nixie: NixieClient, read: StopRead): Promise<readonly Stop[]> {
  const sinceMs = read.sinceMs;
  const stops: Stop[] = [];
  let approvals: Map<string, string[]> | undefined;
  let beforeSeq: number | undefined;

  while (true) {
    const page = await runRead(nixie, 'kernel.activity', {
      // the words that a stop and a cancel are both described with
      query: 'the conversation',
      newestFirst: true,
      limit: 200,
      ...(sinceMs === undefined ? {} : { fromMs: sinceMs }),
      ...(beforeSeq === undefined ? {} : { beforeSeq }),
    });

    for (const record of page.records) {
      if (record.operation === 'conversation.stop' && record.result === 'done') {
        const contents = await runRead(nixie, 'kernel.result', { actionID: record.id });

        const input = contents.input.kind === 'present' ? contents.input.value : null;

        // A stop with no thread is from an earlier release, which stopped the conversation alone.
        if ((pickField(input, 'threadID') ?? CONVERSATION_THREAD_ID) !== read.threadID) {
          continue;
        }

        const ids = pickField(input, 'sendIDs');

        const sendIDs = Array.isArray(ids)
          ? ids.filter((id): id is string => typeof id === 'string')
          : [];

        approvals ??= await readStoppedApprovals(nixie, read.inboxIDs);

        const names = [
          ...(await readStoppedSends(nixie, read.inboxIDs, sendIDs, record.atMs)),
          ...(approvals.get(record.id) ?? []),
        ];

        const cancelledText = names.length === 0 ? null : `Cancelled ${names.join(', ')}.`;
        const stoppedText = cancelledText === null ? 'Stopped.' : `Stopped. ${cancelledText}`;
        const text = record.summary?.sentence === CANCEL_WORDS ? cancelledText : stoppedText;

        if (text !== null) {
          stops.push({ id: record.id, atMs: record.atMs, text });
        }
      }
    }

    if (!page.hasMore || page.nextBeforeSeq === null) {
      return stops;
    }

    beforeSeq = page.nextBeforeSeq;
  }
}

// The question names the action that rejected it, even when approval came after the preview.
async function readStoppedApprovals(
  nixie: NixieClient,
  inboxIDs: readonly InboxID[],
): Promise<Map<string, string[]>> {
  const answered = await Promise.all(
    inboxIDs.map((inboxID) =>
      runRead(nixie, 'kernel.questions', {
        cause: { type: 'threads.thread', id: inboxID },
        state: 'answered',
      }),
    ),
  );

  const names = new Map<string, string[]>();

  for (const question of answered.flat()) {
    const state = question.state;

    if (
      state.kind === 'answered' &&
      state.choice === 'reject' &&
      state.answeredFrom?.type === 'kernel.action'
    ) {
      const id = state.answeredFrom.id;
      const list = names.get(id) ?? [];

      list.push(question.operation);
      names.set(id, list);
    }
  }

  return names;
}

// A send can predate the oldest visible turn. Read back until every listed ID has a name.
async function readStoppedSends(
  nixie: NixieClient,
  inboxIDs: readonly InboxID[],
  ids: readonly string[],
  atMs: number,
): Promise<readonly string[]> {
  const remaining = new Set(ids);

  const names: string[] = [];

  for (const inboxID of inboxIDs) {
    let beforeSeq: number | undefined;
    let hasMore = true;

    while (hasMore && remaining.size > 0) {
      const page = await runRead(nixie, 'kernel.activity', {
        about: { type: 'threads.thread', id: inboxID },
        newestFirst: true,
        toMs: atMs + 1,
        limit: 200,
        ...(beforeSeq === undefined ? {} : { beforeSeq }),
      });

      names.push(...collectSentNames(page.records, remaining));

      beforeSeq = page.nextBeforeSeq ?? undefined;
      hasMore = page.hasMore && beforeSeq !== undefined;
    }
  }

  return names;
}

// Takes each ID it names out of remaining, so a record that two inboxes list names its send once.
function collectSentNames(
  records: readonly ActionRecord[],
  remaining: Set<string>,
): readonly string[] {
  return records.flatMap((record) =>
    record.sends.flatMap((send) => (remaining.delete(send.sendID) ? [record.operation] : [])),
  );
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
  if (queryClient.isFetching({ queryKey: turnActionsKey }) > 0) {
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
