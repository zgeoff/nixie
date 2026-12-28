import { isCallThreadID } from '@heynixie/calls';
import type { WiredRead } from '@heynixie/kernel';
import { findThreadTaskID } from '@heynixie/tasks';
import { THREAD_SUBJECT_TYPE, findAskingThread } from '@heynixie/threads';
import type { ThreadsOptions, ThreadsService } from '@heynixie/threads';
import type { HasStartedTask } from './make-started-task-check.ts';
import type { Inboxes } from './types.ts';

type CanReadRecord = NonNullable<ThreadsOptions['canReadRecord']>;

export interface RecordAccessNeeds extends Inboxes, Pick<ThreadsService, 'readThread'> {
  // Whether this caller may read the record of that inbox.
  readonly canReadRecord: CanReadRecord;
  readonly hasStartedTask: HasStartedTask;
}

// Who may read a thread's record. The conversation decides for its inboxes, and no task reads one. A
// task's thread is read by itself and by the work that asked for the task. Any other thread, such as a
// script's, is read by itself and by whoever may read the thread that started it. You read them all.
export function makeRecordAccess(needs: RecordAccessNeeds): CanReadRecord {
  const probeRecord: CanReadRecord = async (wired, caller, threadID) => {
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
      const isChat = needs.isInboxID(asking) || isCallThreadID(asking);

      return (isOwn || isChat) && needs.canReadRecord(wired, caller, threadID);
    }

    if (isOwn) {
      return true;
    }

    const taskID = findThreadTaskID(threadID);

    if (taskID !== null) {
      return needs.hasStartedTask(wired, asking, taskID);
    }

    const thread = await needs.readThread(wired, threadID);

    const starterID = thread?.startedBy ?? null;

    return starterID !== null && probeRecord(wired, caller, starterID);
  };

  return probeRecord;
}

// Whether the thread may read past its own record, which a blind inbox may not.
async function readIsReader(needs: Inboxes, wired: WiredRead, threadID: string): Promise<boolean> {
  if (!needs.isInboxID(threadID)) {
    return true;
  }

  const inbox = await needs.readInbox(wired, threadID);

  return inbox !== null && !inbox.isBlind;
}
