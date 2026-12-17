import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../constants.ts';
import type { RunOpenedClear, TasksScope } from '../types.ts';

// Opens a run on its own subject, which every call of the run names in its cause.
export async function writeRunOpen(
  tx: WriteTx<TasksScope>,
  opened: RunOpenedClear,
): Promise<string> {
  const run = tx.newSubject(RUN_SUBJECT_TYPE);

  await tx.append({ kind: 'tasks.run-opened', subject: run, clear: { ...opened } });

  return run.id;
}
