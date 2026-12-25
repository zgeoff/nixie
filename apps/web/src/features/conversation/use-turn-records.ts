import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { readAgain } from '../../system/act/read-again.ts';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import type { WireEvent } from '../../system/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { findRefusedAction } from './find-refused-action.ts';
import { findTurnTrouble } from './find-turn-trouble.ts';
import { shouldReadRefusal } from './should-read-refusal.ts';
import { shouldReadTrouble } from './should-read-trouble.ts';
import { isTurnEvent } from './turns/is-turn-event.ts';
import type { TranscriptRecord, TurnTrouble } from './types.ts';

export interface TurnRecords {
  // oldest first
  readonly records: readonly TranscriptRecord[];

  // what went wrong with the conversation's last turns
  readonly trouble: TurnTrouble;

  // the action of the last call, when it was refused
  readonly refusedActionID: string | null;

  // the turns that ended, which the live updates may not have told the page
  readonly endedTurnIDs: readonly string[];
}

// The most records that one page of messages asks for.
const recordsPerPage = 200;

// What the conversation's transcript says of its last turns, read whenever the live feed asks for it.
// pages: how many pages of messages show, each of which asks for more records while the page shows them.
export function useTurnRecords(showsRecords: boolean, pages: number): TurnRecords {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const feed = useLiveFeed();

  const query = buildOperationQuery(nixie, 'agent.transcript', {
    threadID: CONVERSATION_THREAD_ID,
    ...(showsRecords ? { limit: recordsPerPage * Math.max(pages, 1) } : {}),
  });

  const transcript = useQuery({
    ...query,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  const records = transcript.data ?? [];
  const trouble = findTurnTrouble(records);
  const refusedActionID = findRefusedAction(records);
  const latest = useRef({ trouble, queryKey: query.queryKey });

  latest.current = { trouble, queryKey: query.queryKey };

  useEffect(
    () =>
      feed.addReader({
        operation: 'agent.transcript',
        shouldRead: (event) => {
          const queryKey = latest.current.queryKey;

          // A read on its way may bring a refusal that the event ends, and one that landed may not
          // show on the page yet.
          const mayShowRefusal =
            queryClient.isFetching({ queryKey }) > 0 ||
            findRefusedAction(queryClient.getQueryData(queryKey) ?? []) !== null;

          return (
            shouldReadTrouble(event, latest.current.trouble) ||
            shouldReadRefusal(event, mayShowRefusal) ||
            isRenewal(event) ||
            (showsRecords && isTurnEvent(event))
          );
        },
        read: () => readAgain(queryClient, buildOperationKey('agent.transcript')),
      }),
    [feed, queryClient, showsRecords],
  );

  return {
    records,
    trouble,
    refusedActionID,
    endedTurnIDs: records.flatMap((record) =>
      record.kind === 'turn-ended' && record.turnID !== null ? [record.turnID] : [],
    ),
  };
}

function isRenewal(event: WireEvent): boolean {
  return event.eventKind === 'agent.renewed' && event.subject.id === CONVERSATION_THREAD_ID;
}
