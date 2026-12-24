import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import type { TimelineNote, TimelineNotes } from '../../system/modules/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { collectShownTurns } from './collect-shown-turns.ts';
import { MemoryNotice } from './memory-notice.tsx';
import { ShownMemories } from './shown-memories.tsx';

const NOTICE_LIMIT = 100;
const TURNS_BACK_MS = 7 * 86_400_000;
const CONVERSATION_THREAD_ID = 'conversation';

// What memory adds under each turn: the changes someone other than the owner made, and the memories
// the turn was shown. Both read again on any memory event and when the stream opens again.
export function useMemoryNotes(): TimelineNotes {
  const nixie = useNixieClient();
  const [sinceMs] = useState(() => nixie.now() - TURNS_BACK_MS);
  const notices = useQuery(buildOperationQuery(nixie, 'memory.notices', { limit: NOTICE_LIMIT }));

  const turns = useQuery(
    buildOperationQuery(nixie, 'agent.turns', { threadID: CONVERSATION_THREAD_ID, sinceMs }),
  );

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
      void turns.refetch();
    },
    render: (notes: readonly TimelineNote[]) => {
      const keys = new Set(notes.map((note) => note.key));

      const changes = listed.filter((notice) => keys.has(notice.noticeID));

      const versions = shownTurns
        .filter((turn) => keys.has(turn.turnID))
        .flatMap((turn) => turn.versions);

      const distinct = new Map(
        versions.map((shown) => [`${shown.itemID}@${String(shown.version)}`, shown]),
      );

      return (
        <>
          {changes.length === 0 ? null : <MemoryNotice notices={changes} />}
          {distinct.size === 0 ? null : <ShownMemories versions={[...distinct.values()]} />}
        </>
      );
    },
  };
}
