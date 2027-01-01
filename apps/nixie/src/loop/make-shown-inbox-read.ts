import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { Participant } from '@heynixie/conversation';
import type { SubjectRef, WiredRead } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { ReadCallParent } from '../types.ts';

type ReadParticipation = (
  wired: WiredRead,
  inboxID: string,
  mode: 'historical',
) => Promise<Participant | null>;

// Makes the read of the inbox whose thread shows what an action sends. A call shows it in the thread
// it belongs to, in the inbox of the agent on it. No thread asks for what the user does, so that shows
// in the main conversation.
export function makeShownInboxRead(
  readParticipation: ReadParticipation,
  readCallParent: ReadCallParent,
): (wired: WiredRead, cause: readonly SubjectRef[]) => Promise<string> {
  return async (wired, cause) => {
    const askingID = findAskingThread(cause);
    const call = askingID === null ? null : await readCallParent(wired, askingID);

    if (call !== null) {
      return call.agentInboxID;
    }

    const participant =
      askingID === null ? null : await readParticipation(wired, askingID, 'historical');

    return participant?.inboxID ?? CONVERSATION_THREAD_ID;
  };
}
