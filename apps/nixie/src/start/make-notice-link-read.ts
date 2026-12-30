import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { createConversation } from '@heynixie/conversation';
import type { SubjectRef, WiredRead } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { buildThreadLink } from './build-thread-link.ts';

type Ordinary = ReturnType<typeof createConversation>['ordinary'];

// A tap on a notice opens the thread whose agent sent it, or the conversation when none did.
export function makeNoticeLinkRead(
  ordinary: Ordinary,
): (wired: WiredRead, cause: readonly SubjectRef[]) => Promise<string> {
  return async (wired, cause) => {
    const inboxID = findAskingThread(cause);

    const threadID =
      inboxID === null ? null : await ordinary?.recordLookup.readThread(wired, inboxID);

    return buildThreadLink(threadID ?? CONVERSATION_THREAD_ID);
  };
}
