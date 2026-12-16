import { z } from 'zod';
import { called } from '../signed-in.ts';

const taskSchema = z.object({
  taskID: z.string(),

  // null once the task is forgotten
  name: z.string().nullable(),

  // running: at work. idle: a job's task between runs. The rest say how its last run ended.
  state: z.enum(['running', 'idle', 'done', 'failed', 'interrupted', 'stopped']),

  // the task's final answer, which the conversation also shows
  report: z.string().nullable(),
  createdAtMs: z.int(),
  endedAtMs: z.int().nullable(),
});

export const tasksContract = {
  // running, the default, lists the tasks still at work, oldest first.
  list: called
    .input(z.object({ include: z.enum(['running', 'all']).optional() }))
    .output(z.object({ tasks: z.array(taskSchema) })),

  // Stops a task and withdraws its waiting calls. A task that had already ended answers ended.
  stop: called
    .errors({ NOT_FOUND: { message: 'No task has this ID' } })
    .input(z.object({ taskID: z.string().min(1).max(200) }))
    .output(z.object({ state: z.enum(['stopped', 'ended']) })),
};
