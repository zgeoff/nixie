import type { ModelTurnEnd } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { TasksScope } from '../../types.ts';
import { readRun } from '../state/read-run.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { writeReplyCleared } from './write-reply-cleared.ts';
import { writeRunJudged } from './write-run-judged.ts';

// What the end of a turn makes of the task's run, in the commit that keeps the turn.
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

  // A run that was already waiting across an upgrade can still hold what it said before it waited.
  const judged = end.isSilent ? await writeReplyCleared(tx, run) : run;

  await writeRunJudged(tx, parts, task, {
    run: judged,
    outcome: end.outcome,
    failure: end.failure,
  });
}
