import type { WriteTx } from '@heynixie/kernel';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { toTaskThreadID } from '../state/to-task-thread-id.ts';
import type { TaskParts } from '../types.ts';
import { writeBrief } from './write-brief.ts';
import { writeRunOpened } from './write-run-opened.ts';
import { writeThreadOpened } from './write-thread-opened.ts';

interface OpenOptions {
  readonly wakes: boolean;
}

// Opens a thread of its own for one run of a one-off task, with the brief first. The conversation is
// its starter, which hears what comes after the run has ended, and is no part of its cause.
export async function writeOneOffOpened(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItemRow,
  options: OpenOptions,
): Promise<string> {
  const threadID = toTaskThreadID(task.task_id, tx.newID());

  await writeThreadOpened(tx, parts, task, threadID);
  await writeRunOpened(tx, parts, task, threadID);
  await writeBrief(tx, parts, task, { threadID, wakes: options.wakes });

  return threadID;
}
