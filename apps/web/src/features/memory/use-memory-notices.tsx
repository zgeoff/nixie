import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import type { TimelineNote, TimelineNotes } from '../../system/modules/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MemoryNotice } from './memory-notice.tsx';

const noticeLimit = 100;

// The changes someone other than the owner made to memory, as one line under the turn they came in.
// The list reads again on any memory event and when the stream opens again.
export function useMemoryNotices(): TimelineNotes {
  const nixie = useNixieClient();
  const notices = useQuery(buildOperationQuery(nixie, 'memory.notices', { limit: noticeLimit }));
  const listed = notices.data?.notices ?? [];

  return {
    notes: listed.map((notice) => ({ key: notice.noticeID, atMs: notice.atMs })),
    isFailed: notices.isError,
    retry: () => {
      void notices.refetch();
    },
    render: (notes: readonly TimelineNote[]) => {
      const keys = new Set(notes.map((note) => note.key));

      return <MemoryNotice notices={listed.filter((notice) => keys.has(notice.noticeID))} />;
    },
  };
}
