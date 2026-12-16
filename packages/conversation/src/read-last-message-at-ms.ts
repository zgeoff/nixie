import type { WriteTx } from '@heynixie/core';

// A forgotten message still counts: forgetting erases the words, not the time the actor spoke.
export function readLastMessageAtMs(tx: Pick<WriteTx, 'get'>, actorID: string): number | null {
  const newest = tx.get(
    `SELECT MAX(at_ms) AS at_ms FROM conversation_messages
      WHERE author_kind = 'actor' AND author = ?`,
    actorID,
  )?.['at_ms'];

  return typeof newest === 'number' ? newest : null;
}
