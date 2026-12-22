import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { LIMIT_HOLD_REASON, TASK_KINDS } from '../constants.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { writeTaskEnded } from '../write-task-ended.ts';

// Ends one run. An ongoing task keeps its thread for the next one, unless it ended itself. A one-off
// ends with its run once nothing can start another.
export async function writeRunEnded(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  run: TaskRunRow,
  outcome: 'done' | 'failed',
): Promise<void> {
  const subject = { type: RUN_SUBJECT_TYPE, id: run.run_id } as const;

  const task = await readTask(tx, run.task_id);

  invariant(task !== null, 'a run goes with its task');

  await tx.append({ kind: TASK_KINDS.runEnded, subject, clear: { outcome } });

  if (run.limit_meter !== null) {
    await tx.release(subject, LIMIT_HOLD_REASON);
  }

  const isOver = task.ending_event_id !== null || !(await readGoesOn(tx, parts, run));
  const isThreadOver = isOver || task.is_ongoing === 0;

  await parts.work.finish(tx.wired, run.thread_id, { leave: isThreadOver ? 'ended' : 'open' });

  if (isOver) {
    const state = task.ending_event_id === null ? outcome : 'ended';

    await writeTaskEnded(tx, parts, run.task_id, state);
  }
}

// Whether the task has more to do after this run: an ongoing one always, and a one-off while another
// of its runs works or its wait stands.
async function readGoesOn(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  run: TaskRunRow,
): Promise<boolean> {
  const task = await readTask(tx, run.task_id);

  if (task?.is_ongoing === 1) {
    return true;
  }

  const others = await tx.db
    .selectFrom('tasks_runs')
    .select('run_id')
    .where('task_id', '=', run.task_id)
    .where('state', '=', 'open')
    .executeTakeFirst();

  if (others !== undefined) {
    return true;
  }

  const wait = await parts.waits.read(tx.wired, run.task_id);

  return wait !== null;
}
