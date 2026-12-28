import { isCallThreadID } from '@heynixie/calls';
import type { WiredRead } from '@heynixie/kernel';
import { findThreadTaskID } from '@heynixie/tasks';
import type { TaskStarter } from '@heynixie/tasks';
import type { ThreadsService } from '@heynixie/threads';
import type { Inboxes } from './types.ts';

export type HasStartedTask = (
  wired: WiredRead,
  askingID: string,
  taskID: string,
) => Promise<boolean>;

export interface StartedTaskNeeds extends Inboxes, Pick<ThreadsService, 'readThread'> {
  readonly readTaskStarter: (wired: WiredRead, taskID: string) => Promise<TaskStarter | null>;
}

// Whether the work of a thread asked for that task, which alone lets it read what the task does. Each
// start of a task can have a thread of its own, so a task is known by its ID and any other work by its
// thread. A blind inbox reads no task.
export function makeStartedTaskCheck(needs: StartedTaskNeeds): HasStartedTask {
  return async (wired, askingID, taskID) => {
    const starter = await needs.readTaskStarter(wired, taskID);

    if (starter === null) {
      return false;
    }

    const askingTaskID = findThreadTaskID(askingID);

    if (askingTaskID !== null) {
      return starter.taskID === askingTaskID;
    }

    if (needs.isInboxID(askingID)) {
      const inbox = await needs.readInbox(wired, askingID);

      if (inbox === null || inbox.isBlind) {
        return false;
      }
    }

    const asking = await readChatID(needs, wired, askingID);
    const started = await readChatID(needs, wired, starter.threadID);

    return asking !== null && asking === started;
  };
}

// A call works for the chat that it was started from.
async function readChatID(
  needs: Pick<StartedTaskNeeds, 'readThread'>,
  wired: WiredRead,
  threadID: string,
): Promise<string | null> {
  if (!isCallThreadID(threadID)) {
    return threadID;
  }

  const call = await needs.readThread(wired, threadID);

  return call?.startedBy ?? null;
}
