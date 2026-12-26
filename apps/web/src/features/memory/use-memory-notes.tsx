import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import type { TimelineNote, TimelineNotes } from '../../system/modules/types.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { ShownTurn } from './collect-shown-turns.ts';
import { collectShownTurns } from './collect-shown-turns.ts';
import { MemoryNotice } from './memory-notice.tsx';
import { ShownMemories } from './shown-memories.tsx';

const NOTICE_LIMIT = 100;

// What memory adds under each turn of a thread, the conversation or a task's: the changes the thread
// made to memory, and the memories the turn was shown. Both read again on any memory event and when
// the stream opens again. In the conversation, each turn's own line lists what it was shown.
export function useMemoryNotes(threadID: string): TimelineNotes {
  const nixie = useNixieClient();
  const listsShown = threadID !== CONVERSATION_THREAD_ID;

  const notices = useQuery(
    buildOperationQuery(nixie, 'memory.notices', { threadID, limit: NOTICE_LIMIT }),
  );

  // A task's thread may be opened long after its last turn.
  const turns = useQuery({
    ...buildOperationQuery(nixie, 'agent.turns', { threadID, sinceMs: 0 }),
    enabled: listsShown,
  });

  const listed = notices.data?.notices ?? [];
  const shownTurns = collectShownTurns(turns.data ?? []);

  return {
    notes: [
      ...listed.map((notice) => ({ key: notice.noticeID, atMs: notice.atMs })),
      ...shownTurns.map((turn) => ({ key: turn.turnID, atMs: turn.atMs })),
    ],
    isFailed: notices.isError || turns.isError,
    retry: () => {
      void notices.refetch();

      if (listsShown) {
        void turns.refetch();
      }
    },
    render: (notes: readonly TimelineNote[]) => {
      const keys = new Set(notes.map((note) => note.key));

      const changes = listed.filter((notice) => keys.has(notice.noticeID));
      const grouped = shownTurns.filter((turn) => keys.has(turn.turnID));

      const distinct = new Map(
        grouped
          .flatMap((turn) => turn.versions)
          .map((shown) => [`${shown.itemID}@${String(shown.version)}`, shown]),
      );

      return (
        <>
          {changes.length === 0 ? null : <MemoryNotice notices={changes} />}
          {distinct.size === 0 ? null : (
            <ShownMemories
              threadID={threadID}
              untilMs={pickLastEnd(grouped)}
              versions={[...distinct.values()]}
            />
          )}
        </>
      );
    },
  };
}

// When the last of the turns ended, or null while one still works.
function pickLastEnd(turns: readonly ShownTurn[]): number | null {
  const ends = turns.map((turn) => turn.endedAtMs).filter((endedAtMs) => endedAtMs !== null);

  return ends.length === turns.length ? Math.max(...ends) : null;
}
