import type { WriteTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import { writeRunJudged } from '../runs/write-run-judged.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { readOpenStarter } from './read-open-starter.ts';

// Ends the run of the task that started this one when it waited for nothing else, and so on up, because
// the end of that run can be what the task above waited for. A starter that a message wakes, that works
// or that is at its limit goes on.
export async function writeStartersSettled(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
): Promise<void> {
  let starter = await readOpenStarter(tx, task);

  while (starter !== null) {
    const [run] = await readOpenRuns(tx, starter.task_id);

    if (run === undefined || run.limit_meter !== null) {
      return;
    }

    const turn = await parts.work.readTurnState(tx.wired, run.thread_id);
    const waiting = await parts.work.readWaiting(tx.wired, run.thread_id);

    if (turn !== 'over' || waiting > 0) {
      return;
    }

    await writeRunJudged(tx, parts, starter, { run, outcome: 'finished', failure: null });

    starter = await readOpenStarter(tx, starter);
  }
}
