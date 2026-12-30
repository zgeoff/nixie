import { runRead } from '../../../system/act/run-read.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { InboxID, NixieClient } from '../../../system/types.ts';
import { sortValues } from '../../../system/utils/sort-values.ts';
import type { Turn, TurnWindow } from './types.ts';

// The most turns that one read answers, which are the newest.
const mostTurns = 200;

// Every turn of the conversation in the window, oldest first. It reads on for as long as a read comes
// back full.
export async function readTurns(
  nixie: NixieClient,
  window: TurnWindow,
  threadID: InboxID = CONVERSATION_THREAD_ID,
): Promise<readonly Turn[]> {
  const turns = new Map<string, Turn>();

  let untilMs = window.untilMs;
  let isFull = true;

  while (isFull) {
    const read = await runRead(nixie, 'agent.turns', {
      threadID,
      sinceMs: window.sinceMs ?? 0,
      ...(untilMs === undefined ? {} : { untilMs }),
    });

    const known = turns.size;

    for (const turn of read) {
      turns.set(turn.turnID, turn);
    }

    untilMs = Math.min(...read.map((turn) => turn.startedAtMs));
    isFull = read.length >= mostTurns && turns.size > known;
  }

  return sortValues([...turns.values()], (first, second) => first.startedAtMs - second.startedAtMs);
}
