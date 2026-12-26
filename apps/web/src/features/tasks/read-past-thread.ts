import { runRead } from '../../system/act/run-read.ts';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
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
  message: Pick<SentMessage, 'taskID' | 'sentAtMs' | 'messageID' | 'queuedText'>,
  task: Pick<Task, 'run' | 'isOngoing'>,
): Promise<Place | 'forgotten' | null> {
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

      if (entries.some((entry) => entry.messageID === messageID)) {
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
    return { threadID, atMs: sentAtMs };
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

  // Two identical sends in this batch cannot be told apart once one copy loses its words.
  if (delivered.some((entry) => entry.text === null)) {
    return 'forgotten';
  }

  const found = delivered.some((entry) => {
    if (entry.text === null || message.queuedText === null) {
      return false;
    }

    const text = formatOutsideText(entry.text);

    return entry.isCut ? message.queuedText.startsWith(text) : message.queuedText === text;
  });

  return found ? { threadID, atMs } : 'forgotten';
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

    entries.push(...page.entries);

    after = page.next;
  }

  return entries;
}
