import type { WriteTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { writeBrief } from './write-brief.ts';
import { writeOneOffOpened } from './write-one-off-opened.ts';
import { writeThreadOpened } from './write-thread-opened.ts';

// An ongoing task has its one thread from the start, with its brief for the first run to read. A
// one-off that waits for nothing starts now.
export async function writeFirstThread(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
): Promise<void> {
  if (task.thread_id !== null) {
    await writeThreadOpened(tx, parts, task, task.thread_id);
    await writeBrief(tx, parts, task, { threadID: task.thread_id, wakes: false });

    return;
  }

  if (task.definition.startsOn === null) {
    await writeOneOffOpened(tx, parts, task, null);
  }
}
