import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../constants.ts';
import type { TaskEndState, TasksScope } from '../types.ts';
import { writeAskedEnded } from './asks/write-asked-ended.ts';
import { TASK_KINDS } from './constants.ts';
import type { TaskParts } from './types.ts';

// Ends the task: its wait stops, its name is free, and the rules a yes added for it are taken back.
// Its threads are the caller's to end, in the same transaction.
export async function writeTaskEnded(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages' | 'waits' | 'options'>,
  taskID: string,
  state: TaskEndState,
): Promise<void> {
  const task = { type: TASK_SUBJECT_TYPE, id: taskID } as const;

  await parts.waits.stop(tx.wired, taskID);

  await writeAskedEnded(tx, parts, taskID, state);

  await tx.append({ kind: TASK_KINDS.ended, subject: task, clear: { state } });
  await tx.withdrawQuestions(task);
  await parts.options.rules?.takeBack(tx.wired, task);
}
