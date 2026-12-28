import { isCallThreadID } from '@heynixie/calls';
import type { WiredRead } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE, findAskingThread } from '@heynixie/threads';
import type { ThreadsOptions, ThreadsService } from '@heynixie/threads';
import type { Inboxes } from './types.ts';

export interface RecordAccessNeeds extends Inboxes, Pick<ThreadsService, 'readThread'> {
  // Whether this caller may read the record of that inbox.
  readonly canReadRecord: NonNullable<ThreadsOptions['canReadRecord']>;
}

// Who may read a thread's record. The conversation decides for its inboxes, and no task reads one. Any
// other thread is read by itself and by the inbox recorded as its starter, which for a task is always the
// main chat. A call reads as the chat it was started from. You read them all.
export function makeRecordAccess(
  needs: RecordAccessNeeds,
): NonNullable<ThreadsOptions['canReadRecord']> {
  return async (wired, caller, threadID) => {
    const asking = findAskingThread(caller.cause);

    if (asking === null) {
      return needs.isInboxID(threadID) ? needs.canReadRecord(wired, caller, threadID) : true;
    }

    const isOwn = caller.cause.some(
      (subject) => subject.type === THREAD_SUBJECT_TYPE && subject.id === threadID,
    );

    const isReader = await readIsReader(needs, wired, asking);

    if (!isOwn && !isReader) {
      return false;
    }

    if (needs.isInboxID(threadID)) {
      return needs.canReadRecord(wired, caller, threadID);
    }

    if (isOwn) {
      return true;
    }

    const thread = await needs.readThread(wired, threadID);

    const call = isCallThreadID(asking) ? await needs.readThread(wired, asking) : null;

    return thread !== null && thread.startedBy === (call?.startedBy ?? asking);
  };
}

// Whether the thread may read past its own record: a call, or an inbox that is not blind.
async function readIsReader(needs: Inboxes, wired: WiredRead, threadID: string): Promise<boolean> {
  if (isCallThreadID(threadID)) {
    return true;
  }

  const inbox = needs.isInboxID(threadID) ? await needs.readInbox(wired, threadID) : null;

  return inbox !== null && !inbox.isBlind;
}
