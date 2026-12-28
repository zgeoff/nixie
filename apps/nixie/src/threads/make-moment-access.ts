import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { MomentOptions } from '@heynixie/moments';
import { findAskingThread } from '@heynixie/threads';
import type { ThreadsOptions } from '@heynixie/threads';
import type { Inboxes } from './types.ts';

export type CanReadMoments = NonNullable<MomentOptions['canReadMoments']>;

export interface MomentAccessNeeds extends Inboxes {
  // Whether this caller may read the record of that inbox.
  readonly canReadRecord: NonNullable<ThreadsOptions['canReadRecord']>;
}

// Who may reach the moments of a thread. Those of the main chat and of each task are shared with all
// work that has the tools, though it can't read the rest of the thread. Those of any other inbox are
// its own and yours, and a blind inbox reaches no others.
export function makeMomentAccess(needs: MomentAccessNeeds): CanReadMoments {
  return async (wired, reader, threadID) => {
    const isShared = threadID === CONVERSATION_THREAD_ID || !needs.isInboxID(threadID);
    const asking = findAskingThread(reader.cause);

    if (asking === null) {
      return isShared || needs.canReadRecord(wired, reader, threadID);
    }

    if (!needs.isInboxID(asking)) {
      return isShared;
    }

    const inbox = await needs.readInbox(wired, asking);

    if (inbox === null) {
      return false;
    }

    return threadID === asking || (isShared && !inbox.isBlind);
  };
}
