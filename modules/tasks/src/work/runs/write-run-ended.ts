import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { readAsksByHearing } from '../asks/read-asks-by-hearing.ts';
import { writeAskedEnded } from '../asks/write-asked-ended.ts';
import { writeAsksEnded } from '../asks/write-asks-ended.ts';
import { writeRulesSettled } from '../grant/write-rules-settled.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem, TaskParts } from '../types.ts';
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

  const goesOn = await readGoesOn(tx, parts, task);

  const isOver = isEnding || !goesOn;
  const isThreadOver = isOver || task.is_ongoing === 0;

  await writeRunClosed(tx, parts, run, { ...end, isThreadOver });

  if (isOver) {
    const outcome = isEnding ? 'ended' : end.outcome;

    await writeTaskEnded(tx, parts, run.task_id, outcome);

    return;
  }

  // What each task whose question is still open hears of the run.
  const asked = {
    state: end.outcome === 'failed' ? 'failed' : 'finished',
    stopperThreadID: null,
  } as const;

  if (isThreadOver) {
    // The next start is on a thread that never heard the question.
    await writeAskedEnded(tx, parts, run.task_id, asked);
  } else {
    // The next run is on the same thread, so a question that it read, or has yet to read, can still get
    // its answer. After a failure, one that it read gets none.
    const asks = await readAsksByHearing(tx, parts, run);

    const over = end.outcome === 'failed' ? [...asks.heard, ...asks.gone] : asks.gone;

    await writeAsksEnded(tx, parts, over, asked);
  }

  // Work under way kept the rules that it began with.
  await writeRulesSettled(tx, parts, run.task_id, run.opened_seq);
}

// Whether the task has more to do after this run: an ongoing one always, and a one-off while its wait
// stands.
async function readGoesOn(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
): Promise<boolean> {
  if (task.is_ongoing === 1) {
    return true;
  }

  const wait = await parts.waits.read(tx.wired, task.task_id);

  return wait !== null;
}
