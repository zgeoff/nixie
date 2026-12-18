import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_TASKS, JOB_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import { jobIDInput } from '../inputs/job-id-input.ts';
import { readJobRow } from '../state/read-job-row.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { JobTimers, TasksScope } from '../types.ts';
import { readJobFields } from './read-job-fields.ts';

const unscheduleOutput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('unscheduled') }),
  z.object({ kind: z.literal('ended'), state: z.enum(['unscheduled', 'spent']) }),
]);

const notFound = z.object({ kind: z.literal('not-found') });

// Takes the job off its schedule and cancels its armed timer in one commit. A run already under way
// goes on and ends the job's task when it ends; stop it on its own. An idle task ends now, so
// cleanup erases its transcript.
export function buildUnscheduleJob(
  timers: JobTimers,
): Operation<
  TasksScope,
  z.infer<typeof jobIDInput>,
  z.infer<typeof unscheduleOutput>,
  z.infer<typeof notFound>
> {
  return {
    description:
      'Takes a job off its schedule, so it starts no more runs. A run already working goes on; ' +
      'stop it with tasks_stop.',
    toolName: 'tasks_unschedule',
    input: jobIDInput,
    output: unscheduleOutput,
    refusal: notFound,
    impact: () => CHANGES_TASKS,
    describe: async (input, tx) => ({
      sentence: 'Unschedule a job',
      fields: await readJobFields(tx, input.jobID),
    }),
    apply: async (tx, input) => {
      const row = await readJobRow(tx, input.jobID);

      if (row === null) {
        return refuse({ kind: 'not-found' } as const);
      }

      if (row.state !== 'scheduled') {
        return done({ kind: 'ended', state: row.state } as const);
      }

      if (row.armed_key !== null) {
        await timers.cancel(tx.wired, row.armed_key);
      }

      await tx.append({
        kind: 'tasks.unscheduled',
        subject: { type: JOB_SUBJECT_TYPE, id: input.jobID },
      });

      const task = await readTaskRow(tx, row.task_id);

      if (task?.state === 'idle') {
        await tx.append({
          kind: 'tasks.ended',
          subject: { type: TASK_SUBJECT_TYPE, id: row.task_id },
          clear: { state: 'done' },
        });
      }

      return done({ kind: 'unscheduled' } as const);
    },
  };
}
