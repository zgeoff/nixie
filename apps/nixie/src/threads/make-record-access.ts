import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import type { ThreadsOptions } from '@heynixie/threads';
import type { Inboxes } from './types.ts';

export interface RecordAccessNeeds extends Inboxes {
  // Whether this caller may read the record of that inbox.
  readonly canReadRecord: NonNullable<ThreadsOptions['canReadRecord']>;
}

// Who may read a thread's record. An inbox decides for its own, and a blind caller reads no other
// thread's.
export function makeRecordAccess(
  needs: RecordAccessNeeds,
): NonNullable<ThreadsOptions['canReadRecord']> {
  return async (wired, caller, threadID) => {
    for (const subject of caller.cause) {
      const isOtherInbox =
        subject.type === THREAD_SUBJECT_TYPE &&
        subject.id !== threadID &&
        needs.isInboxID(subject.id);

      if (isOtherInbox) {
        const asking = await needs.readInbox(wired, subject.id);

        if (asking === null || asking.isBlind) {
          return false;
        }
      }
    }

    return needs.isInboxID(threadID) ? needs.canReadRecord(wired, caller, threadID) : true;
  };
}
