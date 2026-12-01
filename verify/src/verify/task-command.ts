import type { HttpClient } from '@wringer/http';
import { z } from 'zod';
import { controlRoutes } from './harness/control-routes';
import { postControl } from './post-control';
import { refuseHarnessless } from './refuse-harnessless';
import { waitForTask } from './wait-for-task';

const argsSchema = z.strictObject({
  name: z.string().min(1),
  state: z.string().min(1),
  record: z.string().min(1),
  waitMs: z.int().positive().optional(),
});

const taskOutput = controlRoutes.tasks.output;

interface TaskContext {
  readonly target: string;
  readonly drivers: { readonly http: HttpClient };
}

// The `task` command checks one task's state and last record, and returns the list with the
// matched task in `task`, so a journey reads its ID with `--get task.taskID`.
export const taskCommand = {
  path: ['task'],
  summary:
    'Check that the task named --name is in the state --state, and that its last record is --record, waiting up to --wait-ms (no wait by default); `data.task` holds the matched task',
  effect: 'read',
  args: argsSchema,
  data: taskOutput.extend({ task: taskOutput.shape.tasks.element }),
  run: (args: z.output<typeof argsSchema>, ctx: TaskContext) => {
    refuseHarnessless(ctx.target, 'task');

    return waitForTask(() => postControl(ctx.drivers.http, controlRoutes.tasks, {}), args);
  },
} as const;
