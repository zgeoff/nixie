import { done, meaning, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_TASKS } from '../constants.ts';
import { taskIDInput } from '../inputs/task-id-input.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import { writeTaskForget } from '../thread/write-task-forget.ts';
import type { TaskForgetPorts } from '../thread/write-task-forget.ts';
import { toSubjectID } from '../to-subject-id.ts';
import type { TasksScope } from '../types.ts';
import { readTaskFields } from './read-task-fields.ts';

const forgotten = z.object({ kind: z.literal('forgotten') });

const forgetRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('not-found') }),
  z.object({ kind: z.literal('belongs-to-job'), jobID: meaning.id('tasks.job') }),
]);

// Erases the task's name, brief and replies, every copy of them, such as its report in the main
// thread, and its transcript. A running task stops, because its row goes with its start.
export function buildForgetTask(
  ports: TaskForgetPorts,
): Operation<
  TasksScope,
  z.infer<typeof taskIDInput>,
  z.infer<typeof forgotten>,
  z.infer<typeof forgetRefusal>
> {
  return {
    description:
      "Forgets a task: erases its name, brief, replies, report and transcript. A job's task " +
      'goes with its job. Nothing can bring it back.',
    input: taskIDInput,
    output: forgotten,
    refusal: forgetRefusal,
    impact: () => CHANGES_TASKS,
    describe: async (input, tx) => ({
      sentence: 'Forget a task',
      fields: await readTaskFields(tx, input.taskID),
    }),
    apply: async (tx, input) => {
      const row = await readTaskRow(tx, input.taskID);

      if (row === null) {
        return refuse({ kind: 'not-found' } as const);
      }

      if (row.job_id !== null) {
        return refuse({
          kind: 'belongs-to-job',
          jobID: toSubjectID(row.job_id, 'tasks.job'),
        } as const);
      }

      await writeTaskForget(tx, ports, row);

      return done({ kind: 'forgotten' } as const);
    },
  };
}
