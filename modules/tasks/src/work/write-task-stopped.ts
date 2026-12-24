import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../constants.ts';
import type { TasksScope } from '../types.ts';
import { TASK_KINDS } from './constants.ts';
import { readOpenRuns } from './state/read-open-runs.ts';
import type { TaskItem, TaskParts } from './types.ts';
import { writeTaskEnded } from './write-task-ended.ts';

// Calls off each run of the task with what it asked, ends its threads and stops its wait.
export async function writeTaskStopped(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
): Promise<void> {
  const runs = await readOpenRuns(tx, task.task_id);

  for (const run of runs) {
    await tx.append({
      kind: TASK_KINDS.runEnded,
      subject: { type: RUN_SUBJECT_TYPE, id: run.run_id },
      clear: { outcome: 'stopped' },
    });

    await parts.work.stop(tx.wired, run.thread_id, { leave: 'ended' });
  }

  // An ongoing task that rests between runs still has its thread.
  if (task.thread_id !== null && runs.length === 0) {
    await parts.work.finish(tx.wired, task.thread_id, { leave: 'ended' });
  }

  await writeTaskEnded(tx, parts, task.task_id, 'stopped');
}
