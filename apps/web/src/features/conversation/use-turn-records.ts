import { useQueries, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { isReadCurrent } from '../../system/act/is-read-current.ts';
import { readAgain } from '../../system/act/read-again.ts';
import { ERASED_EVENT_KIND } from '../../system/live/constants.ts';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import type { WireEvent } from '../../system/types.ts';
import { sortValues } from '../../system/utils/sort-values.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { findTurnTrouble } from './find-turn-trouble.ts';
import { shouldReadTrouble } from './should-read-trouble.ts';
import { isTranscriptShort } from './turns/is-transcript-short.ts';
import { isTurnEvent } from './turns/is-turn-event.ts';
import type { TranscriptRecord, TurnTrouble } from './types.ts';

export interface TurnRecords {
  // oldest first, from the oldest message shown or before it
  readonly records: readonly TranscriptRecord[];
  readonly inboxes: ReadonlyMap<string, string>;
  readonly troubleByInbox: ReadonlyMap<string, TurnTrouble>;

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
export function useTurnRecords(
  showsRecords: boolean,
  pageStarts: readonly number[],
  thread: string | readonly string[] = CONVERSATION_THREAD_ID,
  showsInterruptions = false,
): TurnRecords {
  const threadIDs = useMemo(() => (typeof thread === 'string' ? [thread] : thread), [thread]);
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const feed = useLiveFeed();
  const [limit, setLimit] = useState(firstLimit);

  // draws the page again once an erase has emptied the records
  const [, setErasures] = useState(0);

  const transcripts = useQueries({
    queries: threadIDs.map((threadID) => ({
      ...buildOperationQuery(nixie, 'agent.transcript', { threadID, limit }),
      refetchOnWindowFocus: false,
    })),
  });

  // useQueries cannot use placeholderData from the previous query as a window grows.
  // Read the last completed window for the same inbox until the wider one arrives.
  const rows = threadIDs.map((threadID, index) => {
    const key = [...buildOperationKey('agent.transcript'), { threadID }];
    const previous = queryClient.getQueriesData<readonly TranscriptRecord[]>({ queryKey: key });
    const read = transcripts[index];

    return read?.data ?? previous.findLast(([, data]) => data !== undefined)?.[1] ?? [];
  });

  const isShort = transcripts.some(
    (read) => read.data !== undefined && isTranscriptShort(read.data, limit, pageStarts[0]),
  );

  useEffect(() => {
    if (isShort) {
      setLimit(limit * 2);
    }
  }, [isShort, limit]);

  const records = sortValues(rows.flat(), (first, second) => first.atMs - second.atMs);

  const troubleByInbox = new Map(
    threadIDs.map((threadID, index) => [threadID, findTurnTrouble(rows[index] ?? [])]),
  );

  const latestTrouble = useRef(troubleByInbox);

  latestTrouble.current = troubleByInbox;

  useEffect(() => {
    const stops = threadIDs.map((threadID) =>
      feed.addReader({
        operation: 'agent.transcript',
        shouldRead: (event) =>
          shouldReadTrouble(
            event,
            latestTrouble.current.get(threadID) ?? findTurnTrouble([]),
            threadID,
          ) ||
          (showsInterruptions &&
            event.eventKind === 'agent.interrupt' &&
            event.subject.id === threadID) ||
          hasReopened(event, threadID) ||
          (event.eventKind === ERASED_EVENT_KIND &&
            event.subject.type === 'agent.thread' &&
            event.subject.id === threadID) ||
          (showsRecords && isTurnEvent(event, threadID)),
        read: async (event) => {
          const queryKey = [...buildOperationKey('agent.transcript'), { threadID }];

          if (event?.eventKind !== ERASED_EVENT_KIND) {
            return readAgain(queryClient, queryKey);
          }

          // An old result's expiry may have erased words of the records held here, so they go before
          // the read lands.
          const landed = queryClient.resetQueries({ queryKey });

          setErasures((count) => count + 1);

          await landed;

          return isReadCurrent(queryClient, queryKey);
        },
      }),
    );

    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  }, [feed, queryClient, showsInterruptions, showsRecords, threadIDs]);

  return {
    records,
    trouble: findTurnTrouble(rows[0] ?? []),
    troubleByInbox,
    inboxes: new Map(
      threadIDs.flatMap((threadID, index) =>
        (rows[index] ?? []).map((record) => [record.eventID, threadID] as const),
      ),
    ),
    endedTurnIDs: records.flatMap((record) =>
      record.kind === 'turn-ended' && record.turnID !== null ? [record.turnID] : [],
    ),
  };
}

// Whether a summary or a rebuild opened a new context, whose line on the page needs the record.
function hasReopened(event: WireEvent, threadID: string): boolean {
  return (
    event.subject.id === threadID &&
    (event.eventKind === 'agent.compacted' || event.eventKind === 'agent.renewed')
  );
}
