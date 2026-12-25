import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import type { TimelineNote, TimelineNotes } from '../../system/modules/types.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { TaskNotices } from './task-notices.tsx';

const NOTICE_LIMIT = 100;

// What nixie changed about the tasks that start by themselves. It shows in the conversation alone,
// because a notice says nothing of the thread it came from.
export function useTaskNotices(threadID: string): TimelineNotes {
  const nixie = useNixieClient();
  const isShown = threadID === CONVERSATION_THREAD_ID;

  const read = useQuery({
    ...buildOperationQuery(nixie, 'tasks.notices', { limit: NOTICE_LIMIT }),
    enabled: isShown,
  });

  const listed = isShown ? (read.data?.notices ?? []) : [];

  return {
    notes: listed.map((notice) => ({ key: notice.changeID, atMs: notice.atMs })),
    isFailed: isShown && read.isError,
    retry: () => {
      void read.refetch();
    },
    render: (notes: readonly TimelineNote[]) => {
      const keys = new Set(notes.map((note) => note.key));

      return <TaskNotices notices={listed.filter((notice) => keys.has(notice.changeID))} />;
    },
  };
}
