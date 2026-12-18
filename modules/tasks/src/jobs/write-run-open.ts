import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../constants.ts';
import type { TaskRuns } from '../thread/create-task-runs.ts';
import type { RunOpenedClear, TasksScope } from '../types.ts';

// Opens a run on its own subject, which every call of the run names in its cause.
export async function writeRunOpen(
  tx: WriteTx<TasksScope>,
  opened: RunOpenedClear,

  // null while the loop lists tasks through a pool.
  runs: TaskRuns | null,
): Promise<string> {
  const run = tx.newSubject(RUN_SUBJECT_TYPE);

  await tx.append({ kind: 'tasks.run-opened', subject: run, clear: { ...opened } });
  await runs?.begin(tx, run.id, opened);

  return run.id;
}
