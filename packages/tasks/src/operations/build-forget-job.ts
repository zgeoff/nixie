import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { JOB_SUBJECT_TYPE } from '../constants.ts';
import { parseJobIDInput } from '../inputs/parse-job-id-input.ts';
import { readJobRow } from '../state/read-job-row.ts';
import { writeTaskForget } from '../thread/write-task-forget.ts';
import type { TaskForgetPorts } from '../thread/write-task-forget.ts';
import type { ForgetJobOutput, JobIDInput, Timers } from '../types.ts';

export interface ForgetJobPorts extends TaskForgetPorts {
  readonly timers: Timers;
}

// Erases the job's name and brief, and its task's replies, reports and transcript, and cancels its
// timer.
export function buildForgetJob(ports: ForgetJobPorts): Operation<JobIDInput, ForgetJobOutput> {
  return operation<JobIDInput, ForgetJobOutput>({
    parse: parseJobIDInput,
    run(tx, input) {
      const row = readJobRow(tx, input.jobID);

      if (row === null) {
        return { kind: 'not-found' };
      }

      if (row.state === 'scheduled' && row.armed_key !== null) {
        ports.timers.cancel(tx, row.armed_key);
      }

      writeTaskForget(tx, ports, row.task_id);

      tx.erase({ subject: { type: JOB_SUBJECT_TYPE, id: input.jobID } });

      return { kind: 'forgotten' };
    },
  });
}
