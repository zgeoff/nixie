import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { readAgain } from '../../system/act/read-again.ts';
import { ERASED_EVENT_KIND } from '../../system/live/constants.ts';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import type { WireEvent } from '../../system/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { findTurnTrouble } from './find-turn-trouble.ts';
import { shouldReadTrouble } from './should-read-trouble.ts';
import { isTranscriptShort } from './turns/is-transcript-short.ts';
import { isTurnEvent } from './turns/is-turn-event.ts';
import type { TranscriptRecord, TurnTrouble } from './types.ts';

export interface TurnRecords {
  // oldest first, from the oldest message shown or before it
  readonly records: readonly TranscriptRecord[];

  // what went wrong with the conversation's last turns
  readonly trouble: TurnTrouble;

  // the turns that ended, which the live updates may not have told the page
  readonly endedTurnIDs: readonly string[];
}

// The most records that the first read asks for. Each read that falls short asks for twice as many.
const firstLimit = 200;

// What the conversation's transcript says of the turns shown, read whenever the live feed asks for it.
// pageStarts: when the first message of each page shown was sent, oldest first. An earlier page of
// messages reads the records that belong with it.
export function useTurnRecords(showsRecords: boolean, pageStarts: readonly number[]): TurnRecords {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const feed = useLiveFeed();
  const [limit, setLimit] = useState(firstLimit);

  const transcript = useQuery({
    ...buildOperationQuery(nixie, 'agent.transcript', {
      threadID: CONVERSATION_THREAD_ID,
      limit,
    }),
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
  });

  const records = transcript.data ?? [];
  const isShort = !transcript.isPlaceholderData && isTranscriptShort(records, limit, pageStarts[0]);

  useEffect(() => {
    if (isShort) {
      setLimit(limit * 2);
    }
  }, [isShort, limit]);

  const trouble = findTurnTrouble(records);
  const latest = useRef(trouble);

  latest.current = trouble;

  useEffect(
    () =>
      feed.addReader({
        operation: 'agent.transcript',
        shouldRead: (event) =>
          shouldReadTrouble(event, latest.current) ||
          isRenewal(event) ||
          event.eventKind === ERASED_EVENT_KIND ||
          (showsRecords && isTurnEvent(event)),
        read: () => readAgain(queryClient, buildOperationKey('agent.transcript')),
      }),
    [feed, queryClient, showsRecords],
  );

  return {
    records,
    trouble,
    endedTurnIDs: records.flatMap((record) =>
      record.kind === 'turn-ended' && record.turnID !== null ? [record.turnID] : [],
    ),
  };
}

function isRenewal(event: WireEvent): boolean {
  return event.eventKind === 'agent.renewed' && event.subject.id === CONVERSATION_THREAD_ID;
}
