import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useLiveFeed } from '../live/use-live-feed.ts';
import type { LiveEvent, MemoryNotice } from '../types.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';

export interface MemoryNotices {
  readonly notices: readonly MemoryNotice[];
  readonly isFailed: boolean;

  readonly retry: () => void;
}

const noticeLimit = 100;

// The changes someone other than the owner made to memory, newest first. The stream names no memory
// topic, so the list reads again when a turn or a memory call ends, when an approval changes what
// happened, and when the stream opens again.
export function useMemoryNotices(): MemoryNotices {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const feed = useLiveFeed();

  const notices = useQuery(
    nixie.queryUtils.memory.notices.queryOptions({ input: { limit: noticeLimit } }),
  );

  useEffect(
    () =>
      feed.subscribe((event) => {
        if (isMemoryMoment(event)) {
          void queryClient.invalidateQueries({ queryKey: nixie.queryUtils.memory.notices.key() });
        }
      }),
    [feed, nixie, queryClient],
  );

  return {
    notices: notices.data?.notices ?? [],
    isFailed: notices.isError,
    retry: () => {
      void notices.refetch();
    },
  };
}

function isMemoryMoment(event: LiveEvent): boolean {
  return (
    event.kind === 'opened' ||
    event.kind === 'turn-ended' ||
    event.kind === 'changed' ||
    (event.kind === 'call-ended' && event.name.startsWith('memory'))
  );
}
