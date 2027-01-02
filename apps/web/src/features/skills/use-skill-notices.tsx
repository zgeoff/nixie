import { useQueries, useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import type { ShownThread, TimelineNote, TimelineNotes } from '../../system/modules/types.ts';
import { pickAskingThreadID } from '../../system/questions/pick-asking-thread-id.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildRulingQuery } from './build-ruling-query.ts';
import { SkillNotice } from './skill-notice.tsx';

const noticeLimit = 50;

// The versions of skills that your rules let the assistant save, each as a line under the turn it came
// in, in the thread whose agent saved it. The record of the notice's action names that thread.
export function useSkillNotices(thread: ShownThread): TimelineNotes {
  const nixie = useNixieClient();
  const isShown = thread.inboxIDs.length > 0;

  const notices = useQuery({
    ...buildOperationQuery(nixie, 'skills.notices', { limit: noticeLimit }),
    enabled: isShown,
  });

  const saved = isShown ? (notices.data ?? []) : [];

  // One action can save two skills, and each action is read once.
  const actionIDs = [...new Set(saved.map((notice) => notice.actionID))];

  const records = useQueries({
    queries: actionIDs.map((actionID) => buildRulingQuery(nixie, actionID)),
  });

  const inboxIDs = new Set(thread.inboxIDs);

  const isHere = (actionID: string): boolean => {
    const record = records[actionIDs.indexOf(actionID)]?.data?.records[0];
    const asking = record === undefined ? null : pickAskingThreadID(record);

    return asking !== null && inboxIDs.has(asking);
  };

  // nixie answers the newest first, and the timeline shows them in the order they were saved.
  const listed = saved.filter((notice) => isHere(notice.actionID)).toReversed();

  return {
    notes: listed.map((notice) => ({ key: notice.changeID, atMs: notice.atMs })),
    isFailed: isShown && (notices.isError || records.some((record) => record.isError)),
    retry: () => {
      void notices.refetch();

      for (const record of records) {
        if (record.isError) {
          void record.refetch();
        }
      }
    },
    render: (notes: readonly TimelineNote[]) => {
      const keys = new Set(notes.map((note) => note.key));

      return listed
        .filter((notice) => keys.has(notice.changeID))
        .map((notice) => <SkillNotice key={notice.changeID} notice={notice} />);
    },
  };
}
