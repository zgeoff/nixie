import { runRead } from '../../../system/act/run-read.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { NixieClient } from '../../../system/types.ts';

// When the turn ended, or null when it is not among the newest or still open.
export async function readTurnEnd(nixie: NixieClient, turnID: string): Promise<number | null> {
  const turns = await runRead(nixie, 'agent.turns', {
    threadID: CONVERSATION_THREAD_ID,
    sinceMs: 0,
  });

  return turns.find((turn) => turn.turnID === turnID)?.endedAtMs ?? null;
}
