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
import type { NixieClient, WireEvent } from '../../../system/types.ts';
import { pickField } from '../../../system/utils/pick-field.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { isConversationAction } from '../controls/is-conversation-action.ts';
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
export function useTurns(windows: readonly TurnWindow[], isReady: boolean): TurnsView {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const feed = useLiveFeed();
  const newest = useRef<TurnWindow | undefined>(undefined);

  newest.current = windows.at(-1);

  const sinceMs = windows[0]?.sinceMs;

  const history = useQuery({
    queryKey: [...stopsKey, sinceMs],
    queryFn: () => readStops(nixie, sinceMs),
    meta: { hasLiveReader: true },
    gcTime: 0,
    enabled: isReady,
    refetchOnWindowFocus: false,
  });

  const turnReads = useQueries({
    queries: windows.map((window) => ({
      queryKey: [...turnsKey, window],
      queryFn: async (context) => {
        const signal = context.signal;

        const turns = await readTurns(nixie, window);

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

    const pickTurnKey = (event: WireEvent | null) =>
      event === null || event.eventKind === ERASED_EVENT_KIND
        ? turnsKey
        : [...turnsKey, newest.current];

    const stops = [
      batcher.stop,
      feed.addReader({
        operation: 'kernel.activity',
        shouldRead: (event) =>
          event.eventKind === 'conversation.stopped' ||
          event.eventKind === 'kernel.question-answered' ||
          (event.eventKind === ERASED_EVENT_KIND && event.subject.type.startsWith('kernel.')),
        shouldBatch: (event) => event.eventKind !== 'conversation.stopped',
        isReading: () => queryClient.isFetching({ queryKey: stopsKey, type: 'active' }) > 0,
        read: () => readAgain(queryClient, stopsKey),
      }),
      feed.addReader({
        operation: 'agent.turns',
        shouldRead: (event) =>
          (event.eventKind === ERASED_EVENT_KIND &&
            ((event.subject.type === 'agent.thread' &&
              event.subject.id === CONVERSATION_THREAD_ID) ||
              ['kernel.action', 'threads.message'].includes(event.subject.type))) ||
          (event.subject.id === CONVERSATION_THREAD_ID && event.eventKind.startsWith('agent.')),
        shouldBatch: () => true,
        isReading: (event) =>
          queryClient.isFetching({ queryKey: pickTurnKey(event), type: 'active' }) > 0,
        read: (event) => readAgain(queryClient, pickTurnKey(event)),
      }),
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
  }, [feed, nixie, queryClient]);

  // a turn that began in one stretch and ended in the next is in both
  const turns = new Map(
    turnReads.flatMap((read) => read.data ?? []).map((turn) => [turn.turnID, turn]),
  );

  const failed = [history, ...turnReads, ...actionReads].filter((read) => read.isError);

  return {
    stops: history.data ?? [],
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

async function readStops(
  nixie: NixieClient,
  sinceMs: number | undefined,
): Promise<readonly Stop[]> {
  const stops: Stop[] = [];
  let approvals: Map<string, string[]> | undefined;
  let beforeSeq: number | undefined;

  while (true) {
    const page = await runRead(nixie, 'kernel.activity', {
      query: 'Stop the conversation',
      newestFirst: true,
      limit: 200,
      ...(sinceMs === undefined ? {} : { fromMs: sinceMs }),
      ...(beforeSeq === undefined ? {} : { beforeSeq }),
    });

    for (const record of page.records) {
      if (record.operation === 'conversation.stop' && record.result === 'done') {
        const contents = await runRead(nixie, 'kernel.result', { actionID: record.id });

        const ids =
          contents.input.kind === 'present' ? pickField(contents.input.value, 'sendIDs') : null;

        const sendIDs = Array.isArray(ids)
          ? ids.filter((id): id is string => typeof id === 'string')
          : [];

        approvals ??= await readStoppedApprovals(nixie);

        const names = [
          ...(await readStoppedSends(nixie, sendIDs, record.atMs)),
          ...(approvals.get(record.id) ?? []),
        ];

        const text = names.length === 0 ? 'Stopped.' : `Stopped. Cancelled ${names.join(', ')}.`;

        stops.push({ id: record.id, atMs: record.atMs, text });
      }

      if (record.operation === 'kernel.answer' && record.result === 'done') {
        const name = await readStoppedApproval(nixie, record.id);

        if (name !== null) {
          stops.push({ id: record.id, atMs: record.atMs, text: `Cancelled ${name}.` });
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
async function readStoppedApprovals(nixie: NixieClient): Promise<Map<string, string[]>> {
  const questions = await runRead(nixie, 'kernel.questions', {
    cause: { type: 'threads.thread', id: CONVERSATION_THREAD_ID },
    state: 'answered',
  });

  const names = new Map<string, string[]>();

  for (const question of questions) {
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
  ids: readonly string[],
  atMs: number,
): Promise<readonly string[]> {
  const remaining = new Set(ids);

  const names: string[] = [];
  let beforeSeq: number | undefined;

  while (remaining.size > 0) {
    const page = await runRead(nixie, 'kernel.activity', {
      about: { type: 'threads.thread', id: CONVERSATION_THREAD_ID },
      newestFirst: true,
      toMs: atMs + 1,
      limit: 200,
      ...(beforeSeq === undefined ? {} : { beforeSeq }),
    });

    for (const record of page.records) {
      for (const send of record.sends) {
        if (remaining.delete(send.sendID)) {
          names.push(record.operation);
        }
      }
    }

    if (!page.hasMore || page.nextBeforeSeq === null) {
      break;
    }

    beforeSeq = page.nextBeforeSeq;
  }

  return names;
}

// Earlier stops rejected each approval separately, sometimes before the stop itself failed.
async function readStoppedApproval(nixie: NixieClient, answerID: string): Promise<string | null> {
  const contents = await runRead(nixie, 'kernel.result', { actionID: answerID });

  const rejected =
    contents.result?.kind === 'done' ? pickField(contents.result.value, 'result') : null;

  const actionID = pickField(rejected, 'actionID');

  if (
    typeof actionID !== 'string' ||
    pickField(rejected, 'kind') !== 'rejected' ||
    pickField(rejected, 'note') !== 'The conversation was stopped.'
  ) {
    return null;
  }

  const page = await runRead(nixie, 'kernel.activity', { actionID });

  const [record] = page.records;

  return record !== undefined && isConversationAction(record) ? record.operation : null;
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
