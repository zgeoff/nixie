import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_TASKS, JOB_SUBJECT_TYPE } from '../constants.ts';
import { jobIDInput } from '../inputs/job-id-input.ts';
import { readJobRow } from '../state/read-job-row.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import { writeTaskForget } from '../thread/write-task-forget.ts';
import type { TaskForgetPorts } from '../thread/write-task-forget.ts';
import type { JobTimers, TasksScope } from '../types.ts';
import { readJobFields } from './read-job-fields.ts';

export interface ForgetJobPorts extends TaskForgetPorts {
  readonly timers: JobTimers;
}

const forgotten = z.object({ kind: z.literal('forgotten') });
const notFound = z.object({ kind: z.literal('not-found') });

// Erases the job's name and brief, and its task's replies, reports and transcript, and cancels its
// timer.
export function buildForgetJob(
  ports: ForgetJobPorts,
): Operation<
  TasksScope,
  z.infer<typeof jobIDInput>,
  z.infer<typeof forgotten>,
  z.infer<typeof notFound>
> {
  return {
    description:
      "Forgets a job: cancels its schedule and erases its name, brief, and its task's replies, " +
      'reports and transcript. Nothing can bring it back.',
    input: jobIDInput,
    output: forgotten,
    refusal: notFound,
    impact: () => CHANGES_TASKS,
    describe: async (input, tx) => ({
      sentence: 'Forget a job',
      fields: await readJobFields(tx, input.jobID),
    }),
    apply: async (tx, input) => {
      const row = await readJobRow(tx, input.jobID);

      if (row === null) {
        return refuse({ kind: 'not-found' } as const);
      }

      if (row.state === 'scheduled' && row.armed_key !== null) {
        await ports.timers.cancel(tx.wired, row.armed_key);
      }

      const task = await readTaskRow(tx, row.task_id);

      if (task !== null) {
        await writeTaskForget(tx, ports, task);
      }

      await tx.forget({ type: JOB_SUBJECT_TYPE, id: input.jobID });

      return done({ kind: 'forgotten' } as const);
    },
  };
}
