import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { JOB_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import { parseJobIDInput } from '../inputs/parse-job-id-input.ts';
import { readJobRow } from '../state/read-job-row.ts';
import { toThreadID } from '../to-thread-id.ts';
import type { EraseTranscript, ForgetJobOutput, JobIDInput, Timers } from '../types.ts';

// Erases the job's name and brief, every task it started with their replies, reports and
// transcripts, and cancels its timer.
export function buildForgetJob(
  timers: Timers,
  eraseTranscript: EraseTranscript,
): Operation<JobIDInput, ForgetJobOutput> {
  return operation<JobIDInput, ForgetJobOutput>({
    parse: parseJobIDInput,
    run(tx, input) {
      const row = readJobRow(tx, input.jobID);

      if (row === null) {
        return { kind: 'not-found' };
      }

      if (row.state === 'scheduled' && row.armed_key !== null) {
        timers.cancel(tx, row.armed_key);
      }

      const taskIDs = tx
        .all('SELECT task_id FROM tasks_items WHERE job_id = ?', input.jobID)
        .map((task) => task['task_id'])
        .filter((taskID) => typeof taskID === 'string');

      for (const taskID of taskIDs) {
        tx.erase({ subject: { type: TASK_SUBJECT_TYPE, id: taskID } });

        eraseTranscript(tx, toThreadID(taskID));
      }

      tx.erase({ subject: { type: JOB_SUBJECT_TYPE, id: input.jobID } });

      return { kind: 'forgotten' };
    },
  });
}
