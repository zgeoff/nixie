import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { JOB_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import { parseJobIDInput } from '../inputs/parse-job-id-input.ts';
import { readJobRow } from '../state/read-job-row.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { JobIDInput, TaskEndedOpen, Timers, UnscheduleJobOutput } from '../types.ts';

// Takes the job off its schedule and cancels its armed timer in one commit. A run already under way
// goes on and ends the job's task when it ends; stop it on its own. An idle task ends now, so cleanup
// erases its transcript.
export function buildUnscheduleJob(timers: Timers): Operation<JobIDInput, UnscheduleJobOutput> {
  return operation<JobIDInput, UnscheduleJobOutput>({
    parse: parseJobIDInput,
    run(tx, input) {
      const row = readJobRow(tx, input.jobID);

      if (row === null) {
        return { kind: 'not-found' };
      }

      if (row.state !== 'scheduled') {
        return { kind: 'ended', state: row.state };
      }

      if (row.armed_key !== null) {
        timers.cancel(tx, row.armed_key);
      }

      tx.append({
        kind: 'tasks.unscheduled',
        subject: { type: JOB_SUBJECT_TYPE, id: input.jobID },
        payload: {},
      });

      if (readTaskRow(tx, row.task_id)?.state === 'idle') {
        const open: TaskEndedOpen = { state: 'done' };

        tx.append({
          kind: 'tasks.ended',
          subject: { type: TASK_SUBJECT_TYPE, id: row.task_id },
          open: { ...open },
          payload: {},
        });
      }

      return { kind: 'unscheduled' };
    },
  });
}
