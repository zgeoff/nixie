import type { HttpClient } from '@wringer/http';
import { z } from 'zod';
import { controlRoutes } from './harness/control-routes.ts';
import { postControl } from './post-control.ts';
import { refuseHarnessless } from './refuse-harnessless.ts';

const argsSchema = z.strictObject({ name: z.string().min(1) });
const taskOutput = controlRoutes.tasks.output;

interface TaskContext {
  readonly target: string;
  readonly drivers: { readonly http: HttpClient };
}

// `data.task` holds the task named --name that changed last, or null when none has it yet, so a
// check reads its ID with `--get task.taskID`. The list puts the task that changed last first. It
// checks no value: an agent reads the task's state and records.
export const taskCommand = {
  path: ['task'],
  summary:
    'Read the task named --name that changed last, with its state and the kinds of its records, oldest first, in `data.task`, or null when no task has the name',
  effect: 'read',
  args: argsSchema,
  data: taskOutput.extend({ task: taskOutput.shape.tasks.element.nullable() }),
  run: async (args: z.output<typeof argsSchema>, ctx: TaskContext) => {
    refuseHarnessless(ctx.target, 'task');

    const listed = await postControl(ctx.drivers.http, controlRoutes.tasks, {});

    const named = listed.tasks.filter((task) => task.name === args.name);

    return { tasks: named, task: named[0] ?? null };
  },
} as const;
