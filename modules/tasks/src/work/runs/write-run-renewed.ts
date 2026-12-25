import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { LIMIT_HOLD_REASON, TASK_KINDS } from '../constants.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { writeRunBegun } from './write-run-begun.ts';
import { writeStartChecked } from './write-start-checked.ts';

// Begins a run that did nothing yet again on its thread, with what the task has now. A run keeps the
// tools it began with, and this one began before the user agreed to them.
export async function writeRunRenewed(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  run: TaskRunRow,
): Promise<void> {
  const subject = { type: RUN_SUBJECT_TYPE, id: run.run_id } as const;

  await parts.work.finish(tx.wired, run.thread_id, { leave: 'open' });

  const begun = await writeRunBegun(tx, parts, task, { run: subject, threadID: run.thread_id });

  await tx.append({
    kind: TASK_KINDS.runRenewed,
    subject,
    clear: { taskID: task.task_id, limits: { ...begun.limits } },
  });

  if (run.limit_meter !== null) {
    await tx.release(subject, LIMIT_HOLD_REASON);
  }

  await writeStartChecked(tx, parts, task, { runID: run.run_id, begun });
}
