import { runRead } from '../../../system/act/run-read.ts';
import type { NixieClient } from '../../../system/types.ts';
import { conversationThreadID } from '../constants.ts';

// When the turn ended, or null when it is not among the newest or still open.
export async function readTurnEnd(nixie: NixieClient, turnID: string): Promise<number | null> {
  const turns = await runRead(nixie, 'agent.turns', { threadID: conversationThreadID, sinceMs: 0 });

  return turns.find((turn) => turn.turnID === turnID)?.endedAtMs ?? null;
}
