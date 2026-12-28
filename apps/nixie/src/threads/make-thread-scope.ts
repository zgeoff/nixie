import type { WiredRead } from '@heynixie/kernel';
import type { Inboxes } from './types.ts';

// What a thread reads of the user's own context: what the conversation does, nothing, or what
// whatever else runs it was given.
export type ThreadScope = 'conversation' | 'blind' | 'other';

// An inbox that can't be read gets nothing, as a blind one does.
export function makeThreadScope(
  needs: Inboxes,
): (wired: WiredRead, threadID: string) => Promise<ThreadScope> {
  return async (wired, threadID) => {
    if (!needs.isInboxID(threadID)) {
      return 'other';
    }

    const inbox = await needs.readInbox(wired, threadID);

    return inbox === null || inbox.isBlind ? 'blind' : 'conversation';
  };
}
