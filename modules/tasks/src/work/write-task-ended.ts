import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../constants.ts';
import type { TaskEndState, TasksScope } from '../types.ts';
import { writeAskedEnded } from './asks/write-asked-ended.ts';
import { TASK_KINDS } from './constants.ts';
import { writeRulesSettled } from './grant/write-rules-settled.ts';
import type { TaskParts } from './types.ts';

// Ends the task: its wait stops, its name is free, its cards close, and the rules a yes added go. Its
// threads are the caller's to end, in the same transaction.
export async function writeTaskEnded(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  taskID: string,
  state: TaskEndState,
): Promise<void> {
  const subject = { type: TASK_SUBJECT_TYPE, id: taskID } as const;

  await parts.waits.stop(tx.wired, taskID);

  await writeAskedEnded(tx, parts, taskID, { state, stopperThreadID: null });

  await tx.append({ kind: TASK_KINDS.ended, subject, clear: { state } });
  await tx.withdrawQuestions(subject);

  await writeRulesSettled(tx, parts, taskID);
}
