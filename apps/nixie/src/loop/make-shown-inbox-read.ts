import type { Participant } from '@heynixie/conversation';
import type { SubjectRef, WiredRead } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { ReadCallParent } from '../types.ts';

type ReadParticipation = (
  wired: WiredRead,
  inboxID: string,
  mode: 'historical',
) => Promise<Participant | null>;

// Makes the read of the inbox whose thread shows what an action sends, or null when no thread is
// behind the action. A call shows it in the thread it belongs to, in the inbox of the agent on it.
export function makeShownInboxRead(
  readParticipation: ReadParticipation,
  readCallParent: ReadCallParent,
): (wired: WiredRead, cause: readonly SubjectRef[]) => Promise<string | null> {
  return async (wired, cause) => {
    const askingID = findAskingThread(cause);

    if (askingID === null) {
      return null;
    }

    const call = await readCallParent(wired, askingID);

    if (call !== null) {
      return call.agentInboxID;
    }

    const participant = await readParticipation(wired, askingID, 'historical');

    return participant?.inboxID ?? null;
  };
}
