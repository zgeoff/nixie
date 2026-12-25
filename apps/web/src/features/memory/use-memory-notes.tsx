import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import type { TimelineNote, TimelineNotes } from '../../system/modules/types.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { ShownTurn } from './collect-shown-turns.ts';
import { collectShownTurns } from './collect-shown-turns.ts';
import { MemoryNotice } from './memory-notice.tsx';
import { ShownMemories } from './shown-memories.tsx';

const NOTICE_LIMIT = 100;
const TURNS_BACK_MS = 7 * 86_400_000;

// What memory adds under each turn: the changes someone other than the owner made, and the memories
// the turn was shown. They show in the conversation alone, because a notice says nothing of the
// thread it came from. Both read again on any memory event and when the stream opens again.
export function useMemoryNotes(threadID: string): TimelineNotes {
  const nixie = useNixieClient();
  const [sinceMs] = useState(() => nixie.now() - TURNS_BACK_MS);
  const isShown = threadID === CONVERSATION_THREAD_ID;

  const notices = useQuery({
    ...buildOperationQuery(nixie, 'memory.notices', { limit: NOTICE_LIMIT }),
    enabled: isShown,
  });

  const turns = useQuery({
    ...buildOperationQuery(nixie, 'agent.turns', { threadID: CONVERSATION_THREAD_ID, sinceMs }),
    enabled: isShown,
  });

  const listed = isShown ? (notices.data?.notices ?? []) : [];
  const shownTurns = isShown ? collectShownTurns(turns.data ?? []) : [];

  return {
    notes: [
      ...listed.map((notice) => ({ key: notice.noticeID, atMs: notice.atMs })),
      ...shownTurns.map((turn) => ({ key: turn.turnID, atMs: turn.atMs })),
    ],
    isFailed: isShown && (notices.isError || turns.isError),
    retry: () => {
      void notices.refetch();
      void turns.refetch();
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
              threadID={CONVERSATION_THREAD_ID}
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
