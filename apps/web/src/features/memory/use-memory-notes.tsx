import { useQueries } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import type { ShownThread, TimelineNote, TimelineNotes } from '../../system/modules/types.ts';
import { sortValues } from '../../system/utils/sort-values.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MemoryNotice } from './memory-notice.tsx';

const NOTICE_LIMIT = 100;

// The changes that the thread's agents made to memory, under each turn. They read again on any memory
// event and when the stream opens again. Each turn's own line lists the memories it was shown.
export function useMemoryNotes(thread: ShownThread): TimelineNotes {
  const nixie = useNixieClient();

  const reads = useQueries({
    queries: thread.inboxIDs.map((inboxID) =>
      buildOperationQuery(nixie, 'memory.notices', { threadID: inboxID, limit: NOTICE_LIMIT }),
    ),
  });

  const listed = sortValues(
    reads.flatMap((read) => read.data?.notices ?? []),
    (first, second) => second.seq - first.seq,
  );

  return {
    notes: listed.map((notice) => ({ key: notice.noticeID, atMs: notice.atMs })),
    isFailed: reads.some((read) => read.isError),
    retry: () => {
      for (const read of reads) {
        void read.refetch();
      }
    },
    render: (notes: readonly TimelineNote[]) => {
      const keys = new Set(notes.map((note) => note.key));

      return <MemoryNotice notices={listed.filter((notice) => keys.has(notice.noticeID))} />;
    },
  };
}
