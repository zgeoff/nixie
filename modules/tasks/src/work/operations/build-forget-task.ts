import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { taskIDInput } from '../../inputs/task-id-input.ts';
import type { TasksScope } from '../../types.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { writeTaskStopped } from '../write-task-stopped.ts';
import { readNameFields } from './read-name-fields.ts';

const forgotten = z.object({
  kind: z.literal('forgotten'),
});

const notFound = z.object({ kind: z.literal('not-found') });

export function buildForgetTask(
  parts: TaskParts,
): Operation<
  TasksScope,
  z.infer<typeof taskIDInput>,
  z.infer<typeof forgotten>,
  z.infer<typeof notFound>
> {
  return {
    description: 'Stops and forgets a task. Earlier conversations and work it produced stay.',
    input: taskIDInput,
    output: forgotten,
    refusal: notFound,
    describeRefusal: () => 'There is no task with that ID.',
    impact: () => CHANGES_TASKS,
    describe: async (input, tx) => ({
      sentence: 'Forget a task',
      fields: await readNameFields(tx, input.taskID),
    }),
    apply: async (tx, input) => {
      const task = await readTask(tx, input.taskID);

      if (task === null) {
        return refuse({ kind: 'not-found' } as const);
      }

      if (task.state === 'open') {
        await writeTaskStopped(tx, parts, task, 'forgotten');
      }

      await tx.forget({ type: TASK_SUBJECT_TYPE, id: task.task_id });

      return done({
        kind: 'forgotten',
      } as const);
    },
  };
}
