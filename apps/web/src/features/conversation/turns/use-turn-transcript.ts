import type { UseQueryResult } from '@tanstack/react-query';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { buildOperationQuery } from '../../../system/act/build-operation-query.ts';
import type { InboxID } from '../../../system/types.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import type { TranscriptRecord } from '../types.ts';
import { isTranscriptShort } from './is-transcript-short.ts';
import type { Turn } from './types.ts';

interface TurnTranscriptRequest {
  readonly inboxID: InboxID;
  readonly turn: Turn;

  // Whether what the page holds will do once it has the whole turn. Left out, each opening reads again.
  readonly takesHeld?: boolean;
}

export interface TurnTranscript {
  readonly read: UseQueryResult<readonly TranscriptRecord[]>;

  // whether the records don't reach back to the turn's start yet, so a longer read follows
  readonly isShort: boolean;
}

// The transcript's newest records, read further back until they hold the whole turn.
export function useTurnTranscript(request: TurnTranscriptRequest): TurnTranscript {
  const nixie = useNixieClient();
  const turn = request.turn;
  const takesHeld = request.takesHeld === true;
  const [limit, setLimit] = useState(200);

  const read = useQuery({
    ...buildOperationQuery(nixie, 'agent.transcript', { threadID: request.inboxID, limit }),
    staleTime: (query) =>
      takesHeld && hasRecord(query.state.data, turn, 'turn-ended') ? Number.POSITIVE_INFINITY : 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    meta: { hidesOldOnFailure: true },
  });

  const isShort =
    read.data !== undefined &&
    isTranscriptShort(read.data, limit, turn.startedAtMs) &&
    !hasRecord(read.data, turn, 'input');

  useEffect(() => {
    if (isShort && (takesHeld || read.isFetchedAfterMount) && !read.isError) {
      setLimit(limit * 2);
    }
  }, [isShort, limit, read.isError, read.isFetchedAfterMount, takesHeld]);

  return { read, isShort };
}

function hasRecord(
  records: readonly TranscriptRecord[] | undefined,
  turn: Turn,
  kind: string,
): boolean {
  return records?.some((entry) => entry.turnID === turn.turnID && entry.kind === kind) === true;
}
