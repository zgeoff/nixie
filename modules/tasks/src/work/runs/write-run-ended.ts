import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { writeAskedEnded } from '../asks/write-asked-ended.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { writeTaskEnded } from '../write-task-ended.ts';
import { writeRunClosed } from './write-run-closed.ts';
import type { RunEnding } from './write-run-closed.ts';

// Ends one run. An ongoing task keeps its thread for the next one, unless it ended itself. A one-off
// ends with its run once nothing can start another.
export async function writeRunEnded(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  run: TaskRunRow,
  end: Omit<RunEnding, 'isThreadOver'>,
): Promise<void> {
  const task = await readTask(tx, run.task_id);

  invariant(task !== null, 'a run goes with its task');

  const isEnding = task.ending_event_id !== null;

  const goesOn = await readGoesOn(tx, parts, run);

  const isOver = isEnding || !goesOn;
  const isThreadOver = isOver || task.is_ongoing === 0;

  await writeRunClosed(tx, parts, run, { ...end, isThreadOver });

  if (isOver) {
    const state = isEnding ? 'ended' : end.outcome;

    await writeTaskEnded(tx, parts, run.task_id, state);
  } else if (isThreadOver) {
    // The next start is on a thread that never heard the question.
    await writeAskedEnded(tx, parts, run.task_id, 'finished');
  }
}

// Whether the task has more to do after this run: an ongoing one always, and a one-off while its wait
// stands.
async function readGoesOn(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  run: TaskRunRow,
): Promise<boolean> {
  const task = await readTask(tx, run.task_id);

  if (task?.is_ongoing === 1) {
    return true;
  }

  const wait = await parts.waits.read(tx.wired, run.task_id);

  return wait !== null;
}
