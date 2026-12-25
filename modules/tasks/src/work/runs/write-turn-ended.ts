import type { ModelTurnEnd } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { TasksScope } from '../../types.ts';
import { writeStartersSettled } from '../started/write-starters-settled.ts';
import { readRun } from '../state/read-run.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { writeRunJudged } from './write-run-judged.ts';

// What the end of a turn makes of the task's run, in the commit that keeps the turn, and of the run of
// each task above it that waited for this one.
export async function writeTurnEnded(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  end: ModelTurnEnd,
): Promise<void> {
  const run = end.run === null ? null : await readRun(tx, end.run.id);

  // The turn of a run that was stopped, or of a task that was forgotten, changes nothing.
  if (run?.state !== 'open') {
    return;
  }

  const task = await readTask(tx, run.task_id);

  invariant(task !== null, 'a run goes with its task');

  await writeRunJudged(tx, parts, task, { run, outcome: end.outcome, failure: end.failure });
  await writeStartersSettled(tx, parts, task);
}
