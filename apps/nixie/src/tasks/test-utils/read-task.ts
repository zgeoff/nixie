import invariant from 'tiny-invariant';
import type { TaskHost } from './types.ts';

export async function readTask(ctx: TaskHost, taskID: string) {
  const tasks = await ctx.readTasks();

  const task = tasks.find((one) => one.taskID === taskID);

  invariant(task !== undefined, `no task has the ID ${taskID}`);

  return task;
}
