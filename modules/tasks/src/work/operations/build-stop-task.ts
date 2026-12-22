import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_TASKS } from '../../constants.ts';
import { taskIDInput } from '../../inputs/task-id-input.ts';
import type { TasksScope } from '../../types.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { writeTaskStopped } from '../write-task-stopped.ts';
import { readNameFields } from './read-name-fields.ts';

const stopTaskOutput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('stopped') }),
  z.object({
    kind: z.literal('ended'),
    state: z.enum(['done', 'failed', 'stopped', 'ended', 'skipped']),
  }),
]);

const notFound = z.object({ kind: z.literal('not-found') });

export function buildStopTask(
  parts: TaskParts,
): Operation<
  TasksScope,
  z.infer<typeof taskIDInput>,
  z.infer<typeof stopTaskOutput>,
  z.infer<typeof notFound>
> {
  return {
    description:
      'Stops a task for good: it does no more work, sends no report, and nothing starts it again. ' +
      'Use it for a task that is no longer needed, one that waits for its next time included. A ' +
      'task that has already ended stays as it is.',
    toolName: 'tasks_stop',
    input: taskIDInput,
    output: stopTaskOutput,
    refusal: notFound,
    impact: () => CHANGES_TASKS,
    describe: async (input, tx) => ({
      sentence: 'Stop a task',
      fields: await readNameFields(tx, input.taskID),
    }),
    apply: async (tx, input) => {
      const task = await readTask(tx, input.taskID);

      if (task === null) {
        return refuse({ kind: 'not-found' } as const);
      }

      if (task.state !== 'open') {
        return done({ kind: 'ended', state: task.state } as const);
      }

      await writeTaskStopped(tx, parts, task);

      return done({ kind: 'stopped' } as const);
    },
  };
}
