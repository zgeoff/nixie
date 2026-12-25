import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { TASK_SUBJECT_TYPE } from '../constants.ts';
import type { TaskEndState, TasksScope } from '../types.ts';
import { writeAskedEnded } from './asks/write-asked-ended.ts';
import { TASK_KINDS } from './constants.ts';
import { writeCardClosed } from './grant/write-card-closed.ts';
import { writeCoverChecked } from './grant/write-cover-checked.ts';
import { writeRulesSettled } from './grant/write-rules-settled.ts';
import { readTask } from './state/read-task.ts';
import type { TaskParts } from './types.ts';

// Ends the task: its wait stops, its name is free, its card closes, and the rules a yes added go once no
// task that it started still works under them. Its threads are the caller's to end, in the same
// transaction.
export async function writeTaskEnded(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  taskID: string,
  state: TaskEndState,
): Promise<void> {
  const task = await readTask(tx, taskID);

  invariant(task !== null, 'a task that ends has its row');

  const subject = { type: TASK_SUBJECT_TYPE, id: taskID } as const;

  await parts.waits.stop(tx.wired, taskID);

  await writeAskedEnded(tx, parts, taskID, state);
  await writeCardClosed(tx, parts, task);

  await tx.append({ kind: TASK_KINDS.ended, subject, clear: { state } });
  await tx.withdrawQuestions(subject);

  await writeRulesSettled(tx, parts, taskID);
  await writeCoverChecked(tx, parts, taskID);
}
