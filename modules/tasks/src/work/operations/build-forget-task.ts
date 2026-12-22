import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { taskIDInput } from '../../inputs/task-id-input.ts';
import type { TasksScope } from '../../types.ts';
import { readTask } from '../state/read-task.ts';
import { toTaskThreadID } from '../state/to-task-thread-id.ts';
import type { TaskParts } from '../types.ts';
import { writeTaskStopped } from '../write-task-stopped.ts';
import { readNameFields } from './read-name-fields.ts';

const forgotten = z.object({ kind: z.literal('forgotten') });
const notFound = z.object({ kind: z.literal('not-found') });

// Erases the task's name, brief and replies, every copy of them, such as its report in the
// conversation, and what the model read on each of its threads. A task that still works stops first.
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
      'Forgets a task: erases its name, brief, replies, reports and transcripts, and stops it. ' +
      'Nothing can bring it back.',
    input: taskIDInput,
    output: forgotten,
    refusal: notFound,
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

      const runs = await tx.db
        .selectFrom('tasks_runs')
        .select('thread_id')
        .distinct()
        .where('task_id', '=', task.task_id)
        .execute();

      if (task.state === 'open') {
        await writeTaskStopped(tx, parts, task);
      }

      await tx.forget({ type: TASK_SUBJECT_TYPE, id: task.task_id });

      const threadIDs = new Set([
        ...runs.map((run) => run.thread_id),
        ...(task.is_ongoing === 1 ? [toTaskThreadID(task.task_id, null)] : []),
      ]);

      for (const threadID of threadIDs) {
        await parts.work.eraseTranscript(tx.wired, threadID);
      }

      return done({ kind: 'forgotten' } as const);
    },
  };
}
