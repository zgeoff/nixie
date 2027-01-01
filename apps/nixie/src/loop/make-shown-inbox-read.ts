import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { Participant } from '@heynixie/conversation';
import type { SubjectRef, WiredRead } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';

type ReadParticipation = (
  wired: WiredRead,
  inboxID: string,
  mode: 'historical',
) => Promise<Participant | null>;

// Makes the read of the inbox whose thread shows what an action sends. A call has no page that shows a
// message, and no thread asks for what the user does, so both show in the main conversation.
export function makeShownInboxRead(
  readParticipation: ReadParticipation,
): (wired: WiredRead, cause: readonly SubjectRef[]) => Promise<string> {
  return async (wired, cause) => {
    const askingID = findAskingThread(cause);

    const participant =
      askingID === null ? null : await readParticipation(wired, askingID, 'historical');

    return participant?.inboxID ?? CONVERSATION_THREAD_ID;
  };
}
