import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_TASKS, RUN_SUBJECT_TYPE } from '../constants.ts';
import { taskIDInput } from '../inputs/task-id-input.ts';
import type { QueuedSlotPorts } from '../jobs/write-queued-slot.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import { writeRunEnd } from '../thread/write-run-end.ts';
import type { TasksScope } from '../types.ts';
import { readTaskFields } from './read-task-fields.ts';

const stopTaskOutput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('stopped') }),
  z.object({
    kind: z.literal('ended'),
    state: z.enum(['idle', 'done', 'failed', 'interrupted', 'stopped']),
  }),
]);

const notFound = z.object({ kind: z.literal('not-found') });

// Stopping the run's cause withdraws its waiting calls and revokes its capability. A job's task
// stops only its run, and rests until the job's next one.
export function buildStopTask(
  ports: QueuedSlotPorts,
): Operation<
  TasksScope,
  z.infer<typeof taskIDInput>,
  z.infer<typeof stopTaskOutput>,
  z.infer<typeof notFound>
> {
  return {
    description:
      'Stops a running task, so it does no more work and sends no report. Use it for a task ' +
      'that is no longer needed. A task that has already ended stays as it is.',
    toolName: 'tasks_stop',
    input: taskIDInput,
    output: stopTaskOutput,
    refusal: notFound,
    impact: () => CHANGES_TASKS,
    describe: async (input, tx) => ({
      sentence: 'Stop a task',
      fields: await readTaskFields(tx, input.taskID),
    }),
    apply: async (tx, input) => {
      const row = await readTaskRow(tx, input.taskID);

      if (row === null) {
        return refuse({ kind: 'not-found' } as const);
      }

      if (row.state !== 'running' && row.state !== 'limited') {
        return done({ kind: 'ended', state: row.state } as const);
      }

      if (row.run_id !== null) {
        await tx.stopCause({ type: RUN_SUBJECT_TYPE, id: row.run_id });
      }

      await writeRunEnd(tx, ports, { taskID: row.task_id, jobID: row.job_id, state: 'stopped' });

      return done({ kind: 'stopped' } as const);
    },
  };
}
