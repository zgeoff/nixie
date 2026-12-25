import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { readAgain } from '../../system/act/read-again.ts';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { conversationThreadID } from './constants.ts';
import { findRefusedAction } from './find-refused-action.ts';
import { findTurnTrouble } from './find-turn-trouble.ts';
import { shouldReadRefusal } from './should-read-refusal.ts';
import { shouldReadTrouble } from './should-read-trouble.ts';
import type { TurnTrouble } from './types.ts';

export interface TurnRecords {
  // what went wrong with the conversation's last turns
  readonly trouble: TurnTrouble;

  // the action of the last call, when it was refused
  readonly refusedActionID: string | null;

  // the turns that ended, which the live updates may not have told the page
  readonly endedTurnIDs: readonly string[];
}

// What the conversation's transcript says of its last turns, read whenever the live feed asks for it.
export function useTurnRecords(): TurnRecords {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const feed = useLiveFeed();

  const transcript = useQuery({
    ...buildOperationQuery(nixie, 'agent.transcript', { threadID: conversationThreadID }),
    refetchOnWindowFocus: false,
  });

  const records = transcript.data ?? [];
  const trouble = findTurnTrouble(records);
  const refusedActionID = findRefusedAction(records);
  const latest = useRef({ trouble, refusedActionID });

  latest.current = { trouble, refusedActionID };

  useEffect(
    () =>
      feed.addReader({
        operation: 'agent.transcript',
        shouldRead: (event) => {
          // a read on its way may bring a refusal that the event ends
          const mayShowRefusal =
            latest.current.refusedActionID !== null ||
            queryClient.isFetching({ queryKey: buildOperationKey('agent.transcript') }) > 0;

          return (
            shouldReadTrouble(event, latest.current.trouble) ||
            shouldReadRefusal(event, mayShowRefusal)
          );
        },
        read: () => readAgain(queryClient, buildOperationKey('agent.transcript')),
      }),
    [feed, queryClient],
  );

  return {
    trouble,
    refusedActionID,
    endedTurnIDs: records.flatMap((record) =>
      record.kind === 'turn-ended' && record.turnID !== null ? [record.turnID] : [],
    ),
  };
}
