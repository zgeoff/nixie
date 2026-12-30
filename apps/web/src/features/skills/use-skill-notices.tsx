import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import type { ShownThread, TimelineNote, TimelineNotes } from '../../system/modules/types.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { reverseValues } from '../../system/utils/reverse-values.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { SkillNotice } from './skill-notice.tsx';

const noticeLimit = 50;

// The versions of skills that your rules let the assistant save, each as a line under the turn it came
// in. They show in the conversation alone, because a notice says nothing of the thread it came from.
export function useSkillNotices(thread: ShownThread): TimelineNotes {
  const nixie = useNixieClient();
  const isShown = thread.inboxIDs.includes(CONVERSATION_THREAD_ID);

  const notices = useQuery({
    ...buildOperationQuery(nixie, 'skills.notices', { limit: noticeLimit }),
    enabled: isShown,
  });

  // nixie answers the newest first, and the timeline shows them in the order they were saved.
  const listed = isShown ? reverseValues(notices.data ?? []) : [];

  return {
    notes: listed.map((notice) => ({ key: notice.changeID, atMs: notice.atMs })),
    isFailed: isShown && notices.isError,
    retry: () => {
      void notices.refetch();
    },
    render: (notes: readonly TimelineNote[]) => {
      const keys = new Set(notes.map((note) => note.key));

      return listed
        .filter((notice) => keys.has(notice.changeID))
        .map((notice) => <SkillNotice key={notice.changeID} notice={notice} />);
    },
  };
}
