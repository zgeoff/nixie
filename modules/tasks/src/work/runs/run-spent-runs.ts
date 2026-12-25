import type { WorkerContext } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import { readSpentRun } from '../state/read-spent-run.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { writeRunJudged } from './write-run-judged.ts';

// Ends each run of a one-off whose last wait lapsed or was stopped after its turn. No turn follows to
// judge it, so whoever made the task would otherwise never hear.
export async function runSpentRuns(
  context: WorkerContext<TasksScope>,
  parts: TaskParts,
): Promise<void> {
  const taskIDs = await context.read((tx) => readSpentTaskIDs(tx, parts));

  for (const taskID of taskIDs) {
    if (context.closing.aborted) {
      return;
    }

    await context.write(async (tx) => {
      // A message can have come since the read.
      const run = await readSpentRun(tx, parts, taskID);

      const task = run === null ? null : await readTask(tx, taskID);

      if (run !== null && task !== null) {
        await writeRunJudged(tx, parts, task, { run, outcome: 'finished', failure: null });
      }
    });
  }
}

async function readSpentTaskIDs(
  tx: Parameters<typeof readSpentRun>[0],
  parts: TaskParts,
): Promise<string[]> {
  const open = await tx.db
    .selectFrom('tasks_runs as run')
    .innerJoin('tasks_tasks as task', 'task.task_id', 'run.task_id')
    .select('run.task_id')
    .where('run.state', '=', 'open')
    .where('task.is_ongoing', '=', 0)
    .orderBy('run.opened_seq')
    .execute();

  const spent: string[] = [];

  for (const row of open) {
    const run = await readSpentRun(tx, parts, row.task_id);

    if (run !== null) {
      spent.push(row.task_id);
    }
  }

  return spent;
}
