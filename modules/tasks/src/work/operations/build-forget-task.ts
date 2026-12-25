import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { taskIDInput } from '../../inputs/task-id-input.ts';
import type { TasksScope } from '../../types.ts';
import { writeAskedEnded } from '../asks/write-asked-ended.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { writeTaskStopped } from '../write-task-stopped.ts';
import { readNameFields } from './read-name-fields.ts';

const forgotten = z.object({
  kind: z.literal('forgotten'),

  // a damaged record hid what it links to, so something that quotes the task may stay
  mayLeaveQuotes: z.literal(true).exactOptional(),
});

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

      const runs = await tx.db
        .selectFrom('tasks_runs')
        .select('thread_id')
        .distinct()
        .where('task_id', '=', task.task_id)
        .execute();

      if (task.state === 'open') {
        await writeAskedEnded(tx, parts, task.task_id, 'forgotten');
        await writeTaskStopped(tx, parts, task, 'forgotten');
      }

      const erased = await tx.forget({ type: TASK_SUBJECT_TYPE, id: task.task_id });

      let mayLeaveQuotes = erased.mayLeaveQuotes === true;

      const threadIDs = new Set([
        ...runs.map((run) => run.thread_id),
        ...(task.thread_id === null ? [] : [task.thread_id]),
      ]);

      for (const threadID of threadIDs) {
        const transcript = await parts.work.eraseTranscript(tx.wired, threadID);

        mayLeaveQuotes ||= transcript.mayLeaveQuotes === true;
      }

      return done({
        kind: 'forgotten',
        ...(mayLeaveQuotes ? { mayLeaveQuotes } : {}),
      } as const);
    },
  };
}
