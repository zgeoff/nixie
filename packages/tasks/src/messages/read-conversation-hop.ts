import type { WriteTx } from '@heynixie/core';
import { CONVERSATION_ID } from '../constants.ts';

export interface ConversationHop {
  readonly hop: number;

  // true when the owner already heard, since they last wrote, that messages passed the limit.
  readonly isLimitTold: boolean;
}

// The main thread counts from the owner's newest message: the highest hop of what tasks delivered
// to it since, or 0.
export function readConversationHop(tx: WriteTx, ownerAtMs: number | null): ConversationHop {
  const sinceMs = ownerAtMs ?? -1;

  const found = tx.get(
    `SELECT MAX(CASE WHEN kind <> 'notice' AND state = 'sent' THEN hop END) AS hop,
      MAX(kind = 'notice') AS told
      FROM tasks_messages WHERE to_task = ? AND sent_at_ms > ?`,
    CONVERSATION_ID,
    sinceMs,
  );

  const hop = found?.['hop'];

  return { hop: typeof hop === 'number' ? hop : 0, isLimitTold: found?.['told'] === 1 };
}
