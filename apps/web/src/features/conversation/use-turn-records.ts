import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { readAgain } from '../../system/act/read-again.ts';
import { useLiveFeed } from '../../system/live/use-live-feed.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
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
    ...buildOperationQuery(nixie, 'agent.transcript', { threadID: CONVERSATION_THREAD_ID }),
    refetchOnWindowFocus: false,
  });

  const records = transcript.data ?? [];
  const trouble = findTurnTrouble(records);
  const refusedActionID = findRefusedAction(records);
  const latestTrouble = useRef(trouble);

  latestTrouble.current = trouble;

  useEffect(() => {
    const query = buildOperationQuery(nixie, 'agent.transcript', {
      threadID: CONVERSATION_THREAD_ID,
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
          shouldReadRefusal(event, mayShowRefusal)
        );
      },
      read: () => readAgain(queryClient, buildOperationKey('agent.transcript')),
    });
  }, [feed, nixie, queryClient]);

  return {
    trouble,
    refusedActionID,
    endedTurnIDs: records.flatMap((record) =>
      record.kind === 'turn-ended' && record.turnID !== null ? [record.turnID] : [],
    ),
  };
}
