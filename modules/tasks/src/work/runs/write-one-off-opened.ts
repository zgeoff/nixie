import type { WriteTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import { readKeptMessages } from '../messages/read-kept-messages.ts';
import { writeKeptDelivered } from '../messages/write-kept-delivered.ts';
import { toTaskThreadID } from '../state/to-task-thread-id.ts';
import type { StartedBy, TaskItem, TaskParts } from '../types.ts';
import { readEarlierStartMs } from './read-earlier-start-ms.ts';
import { writeBrief } from './write-brief.ts';
import { writeRunOpened } from './write-run-opened.ts';
import { writeStartedMessage } from './write-started-message.ts';
import { writeThreadOpened } from './write-thread-opened.ts';

// Opens a thread of its own for one run of a one-off task, with the brief first, then when the start
// before it was, then what others wrote since. startedBy is null for one that starts as it is made, which
// its brief wakes. A trigger wakes the thread with a message of its own.
export async function writeOneOffOpened(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  startedBy: StartedBy | null,
): Promise<string> {
  const threadID = toTaskThreadID(task.task_id, tx.newID());

  // Both read before the run opens, which takes the messages and is a start itself.
  const kept = await readKeptMessages(tx, task.task_id);
  const earlierAtMs = await readEarlierStartMs(tx, task.task_id);

  await writeThreadOpened(tx, parts, task, threadID);

  const runID = await writeRunOpened(tx, parts, task, { threadID, startedBy });

  await writeBrief(tx, parts, task, { threadID, wakes: startedBy === null });

  if (startedBy !== null) {
    await writeStartedMessage(tx, parts, task, { threadID, runID, earlierAtMs });
  }

  await writeKeptDelivered(tx, parts, { task, threadID, kept });

  return threadID;
}
