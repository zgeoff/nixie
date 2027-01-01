import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { createConversation } from '@heynixie/conversation';
import type { SubjectRef, WiredRead } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { ReadCallParent } from '../types.ts';
import { buildThreadLink } from './build-thread-link.ts';

type Ordinary = ReturnType<typeof createConversation>['ordinary'];

export function makeNoticeLinkRead(
  ordinary: Ordinary,
  readCallParent: ReadCallParent,
): (wired: WiredRead, cause: readonly SubjectRef[]) => Promise<string> {
  return async (wired, cause) => {
    const inboxID = findAskingThread(cause);
    const call = inboxID === null ? null : await readCallParent(wired, inboxID);

    if (call !== null) {
      return buildThreadLink(call.threadID);
    }

    const threadID =
      inboxID === null ? null : await ordinary?.recordLookup.readThread(wired, inboxID);

    return buildThreadLink(threadID ?? CONVERSATION_THREAD_ID);
  };
}
