import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_TASKS, RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { taskIDInput } from '../../inputs/task-id-input.ts';
import type { TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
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
    description:
      'Stops and forgets a task: erases its name, its brief, its reports and the transcript of its work. Reports already delivered, files it saved and other conversations stay.',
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

      // Forget removes the worker's task and run rows. Keep one run per pending thread
      // so the same worker can finish even if nixie restarts before its next pass.
      const pending = await tx.db
        .selectFrom('tasks_runs')
        .select((eb) => ['thread_id', eb.fn.min('run_id').as('run_id')])
        .where('task_id', '=', task.task_id)
        .where('is_transcript_erased', '=', 0)
        .groupBy('thread_id')
        .execute();

      for (const thread of pending) {
        await tx.append({
          kind: TASK_KINDS.transcriptQueued,
          subject: { type: RUN_SUBJECT_TYPE, id: thread.run_id },
          clear: { threadID: thread.thread_id },
        });
      }

      await tx.forget({ type: TASK_SUBJECT_TYPE, id: task.task_id });

      return done({
        kind: 'forgotten',
      } as const);
    },
  };
}
