import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ignoreRejection } from '@zgeoff/std';
import type { LiveRecord } from '../conversation/use-live-records';
import type { MemoryNotice } from '../types';
import { useNixieClient } from '../utils/use-nixie-client';

export interface MemoryNotices {
  readonly notices: readonly MemoryNotice[];
  readonly isFailed: boolean;

  readonly retry: () => void;
}

export function useMemoryNotices(thread: string, records: readonly LiveRecord[]): MemoryNotices {
  const nixie = useNixieClient();
  const newest = records.findLast((record) => record.kind.startsWith('memory.'))?.sequence ?? 0;
  const listNotices = nixie.queryUtils.memory.listNotices;

  const notices = useQuery(
    listNotices.queryOptions({
      input: { thread },
      queryKey: [...listNotices.queryKey({ input: { thread } }), newest],
      placeholderData: keepPreviousData,
    }),
  );

  return {
    notices: notices.data?.notices ?? [],
    isFailed: notices.isError,
    retry: () => {
      ignoreRejection(notices.refetch(), 'the query keeps its own error');
    },
  };
}
