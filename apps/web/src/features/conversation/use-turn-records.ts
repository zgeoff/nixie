import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { isReadCurrent } from '../../system/act/is-read-current.ts';
import { readAgain } from '../../system/act/read-again.ts';
import { ERASED_EVENT_KIND } from '../../system/live/constants.ts';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import type { WireEvent } from '../../system/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { findRefusedAction } from './find-refused-action.ts';
import { findTurnTrouble } from './find-turn-trouble.ts';
import { shouldReadRefusal } from './should-read-refusal.ts';
import { shouldReadTrouble } from './should-read-trouble.ts';
import { isTranscriptShort } from './turns/is-transcript-short.ts';
import { isTurnEvent } from './turns/is-turn-event.ts';
import type { TranscriptRecord, TurnTrouble } from './types.ts';

export interface TurnRecords {
  // oldest first, from the oldest message shown or before it
  readonly records: readonly TranscriptRecord[];

  // what went wrong with the conversation's last turns
  readonly trouble: TurnTrouble;

  // the action of the last call, when it was refused
  readonly refusedActionID: string | null;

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

  // draws the page again once a forget has emptied the records
  const [, setErasures] = useState(0);

  const transcript = useQuery({
    ...buildOperationQuery(nixie, 'agent.transcript', {
      threadID: CONVERSATION_THREAD_ID,
      limit,
    }),

    // A new function each time, so a draw after a forget looks again at what the last read holds.
    placeholderData: (previous) => previous,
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
  const refusedActionID = findRefusedAction(records);
  const latestTrouble = useRef(trouble);

  latestTrouble.current = trouble;

  useEffect(() => {
    const query = buildOperationQuery(nixie, 'agent.transcript', {
      threadID: CONVERSATION_THREAD_ID,
      limit,
    });

    return feed.addReader({
      operation: 'agent.transcript',
      shouldRead: (event) => {
        // A read on its way may bring a refusal that the event ends, and one that landed may not show
        // on the page yet.
        const mayShowRefusal =
          queryClient.isFetching({ queryKey: query.queryKey }) > 0 ||
          findRefusedAction(queryClient.getQueryData(query.queryKey) ?? []) !== null;

        return (
          shouldReadTrouble(event, latestTrouble.current) ||
          shouldReadRefusal(event, mayShowRefusal) ||
          isRenewal(event) ||
          event.eventKind === ERASED_EVENT_KIND ||
          (showsRecords && isTurnEvent(event))
        );
      },
      read: async (event) => {
        const queryKey = buildOperationKey('agent.transcript');

        if (event?.eventKind !== ERASED_EVENT_KIND) {
          return readAgain(queryClient, queryKey);
        }

        // A forget may have erased words of the records held here, so they go before the read lands.
        const landed = queryClient.resetQueries({ queryKey });

        setErasures((count) => count + 1);

        await landed;

        return isReadCurrent(queryClient, queryKey);
      },
    });
  }, [feed, limit, nixie, queryClient, showsRecords]);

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
