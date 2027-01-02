import { useQueries, useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import type { ShownThread, TimelineNote, TimelineNotes } from '../../system/modules/types.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { SkillNotice, buildSkillActionQuery, formatSkillChange } from './skill-notice.tsx';

const noticeLimit = 50;

// Look up the asking inbox before placing a notice outside its tool. Only an older record with
// no asking thread belongs in the main conversation by default.
export function useSkillNotices(thread: ShownThread): TimelineNotes {
  const nixie = useNixieClient();
  const isMain = thread.inboxIDs.includes(CONVERSATION_THREAD_ID);
  const enabled = thread.inboxIDs.length > 0 && thread.sinceMs !== null;

  const notices = useQuery({
    ...buildOperationQuery(nixie, 'skills.notices', { limit: noticeLimit }),
    enabled,
  });

  const sinceMs = thread.sinceMs ?? Number.NEGATIVE_INFINITY;

  const saved = enabled
    ? (notices.data ?? []).filter(
        (notice) => notice.atMs >= sinceMs || thread.actionIDs?.has(notice.actionID) === true,
      )
    : [];

  const unknown = [...new Set(saved.map((notice) => notice.actionID))].filter(
    (id) => thread.actionIDs?.has(id) !== true,
  );

  const reads = useQueries({
    queries: unknown.map((id) => buildSkillActionQuery(nixie, id)),
  });

  const asking = new Map(
    unknown.map((id, index) => {
      const read = reads[index];

      const inboxID =
        read?.isSuccess === true && !read.isPlaceholderData ? read.data.inboxID : undefined;

      return [id, inboxID] as const;
    }),
  );

  const listed = saved
    .filter((notice) => {
      if (thread.actionIDs?.has(notice.actionID) === true) {
        return true;
      }

      const inboxID = asking.get(notice.actionID);

      return inboxID === null ? isMain : inboxID !== undefined && thread.inboxIDs.includes(inboxID);
    })
    .toReversed();

  return {
    notes: listed.map((notice) => ({
      key: notice.changeID,
      atMs: notice.atMs,
      action: {
        actionID: notice.actionID,
        label: formatSkillChange(notice),
        details: <SkillNotice notice={notice} isInTool />,
      },
    })),
    isFailed: (enabled && notices.isError) || reads.some((read) => read.isError),
    retry: () => {
      if (notices.isError) {
        void notices.refetch();
      }

      for (const read of reads) {
        if (read.isError) {
          void read.refetch();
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
