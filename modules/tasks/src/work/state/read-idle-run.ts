import type { ReadTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { readOwnAsks } from '../asks/read-own-asks.ts';
import { readAwaited } from '../started/read-awaited.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { readOpenRuns } from './read-open-runs.ts';

// The run of a one-off that waits for nothing but what it set itself to wait for, or null. It has no open
// turn, card, question, unread message or report to come, and no limit holds it.
export async function readIdleRun(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'work'>,
  task: TaskItem,
): Promise<TaskRunRow | null> {
  const [run] = await readOpenRuns(tx, task.task_id);

  if (
    task.is_ongoing === 1 ||
    run === undefined ||
    run.limit_meter !== null ||
    run.is_card_held === 1
  ) {
    return null;
  }

  const turn = await parts.work.readTurnState(tx.wired, run.thread_id);

  if (turn !== 'over') {
    return null;
  }

  const asks = await readOwnAsks(tx, task.task_id);
  const questions = await tx.readOpenQuestions({ type: RUN_SUBJECT_TYPE, id: run.run_id });
  const waiting = await parts.work.readWaiting(tx.wired, run.thread_id);
  const awaited = await readAwaited(tx, task.task_id);

  return asks.length + questions.length + waiting + awaited.length > 0 ? null : run;
}
