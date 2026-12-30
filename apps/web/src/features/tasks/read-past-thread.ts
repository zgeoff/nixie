import { runRead } from '../../system/act/run-read.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import type { NixieClient } from '../../system/types.ts';
import type { SentMessage, Task, TaskRun, ThreadEntry } from './types.ts';

interface Place {
  readonly threadID: string;
  readonly atMs: number;
}

// For a one-off, the first run after the send took the queued words at its start. A direct send
// arrived during a run. The open run comes after all the finished ones.
export async function readPastThread(
  nixie: NixieClient,
  message: Pick<SentMessage, 'taskID' | 'sentAtMs' | 'messageID'>,
  task: Pick<Task, 'run' | 'isOngoing'>,
): Promise<Place | null> {
  const taskID = message.taskID;
  const sentAtMs = message.sentAtMs;
  const messageID = message.messageID;
  let first: Pick<TaskRun, 'threadID' | 'openedAtMs'> | null = task.run;
  let cursor: string | null | undefined;

  const threads = new Set<string>([`tasks/${taskID}`]);

  while (cursor !== null) {
    const page = await runRead(nixie, 'tasks.runs', {
      taskID,
      ...(task.isOngoing ? {} : { since: sentAtMs }),
      ...(cursor === undefined ? {} : { cursor }),
    });

    for (const run of page.runs) {
      if (task.isOngoing) {
        threads.add(run.threadID);
      } else if (messageID !== null || run.openedAtMs >= sentAtMs) {
        first = run;
      }
    }

    cursor = page.cursor;
  }

  // A quiet message need never start a run before a stop. Look for its ID on the old threads.
  if (task.isOngoing) {
    for (const threadID of threads) {
      const entries = await readAt(nixie, threadID, sentAtMs);

      if (entries.some((entry) => entry.messageID === messageID && entry.text !== null)) {
        return { threadID, atMs: sentAtMs };
      }
    }

    return null;
  }

  if (first === null) {
    return null;
  }

  const threadID = first.threadID;

  if (messageID !== null) {
    const entries = await readAt(nixie, threadID, sentAtMs);

    return entries.some((entry) => entry.messageID === messageID && entry.text !== null)
      ? { threadID, atMs: sentAtMs }
      : null;
  }

  // Delivery gives a queued message a fresh ID. Its copy can be forgotten independently.
  const atMs = first.openedAtMs;

  const entries = await readAt(nixie, threadID, atMs);

  const delivered = entries.filter(
    (entry) =>
      'sentBy' in entry &&
      'thread' in entry.sentBy &&
      entry.sentBy.thread === CONVERSATION_THREAD_ID,
  );

  // The sending action has no delivery ID to distinguish two messages in the same batch.
  return delivered.length === 1 && delivered[0]?.text !== null ? { threadID, atMs } : null;
}

async function readAt(
  nixie: NixieClient,
  threadID: string,
  atMs: number,
): Promise<readonly ThreadEntry[]> {
  const entries: ThreadEntry[] = [];
  let after: string | null | undefined;

  while (after !== null) {
    const page = await runRead(nixie, 'threads.read', {
      threadID,
      from: atMs,
      to: atMs + 1,
      include: ['others'],
      ...(after === undefined ? {} : { after }),
    });

    entries.push(...page.entries.filter((entry) => 'messageID' in entry));

    after = page.next;
  }

  return entries;
}
