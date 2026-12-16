import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { TASK_SUBJECT_TYPE } from '../constants.ts';
import { parseTaskIDInput } from '../inputs/parse-task-id-input.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import { writeRunEnd } from '../thread/write-run-end.ts';
import type { StopTaskOutput, TaskEndedOpen, TaskIDInput } from '../types.ts';

// The task leaves the model loop's pool at once. A turn already under way sends nothing more on
// the task's behalf, and its report, if any, stays with the task. A job's task stops only its run,
// and rests until the job's next one; take the job off its schedule to stop those.
export function buildStopTask(): Operation<TaskIDInput, StopTaskOutput> {
  return operation<TaskIDInput, StopTaskOutput>({
    parse: parseTaskIDInput,
    run(tx, input) {
      const row = readTaskRow(tx, input.taskID);

      if (row === null) {
        return { kind: 'not-found' };
      }

      if (row.state !== 'running') {
        return { kind: 'ended', state: row.state };
      }

      if (row.job_id !== null) {
        writeRunEnd(tx, { taskID: input.taskID, jobID: row.job_id, state: 'stopped' });

        return { kind: 'stopped' };
      }

      const open: TaskEndedOpen = { state: 'stopped' };

      tx.append({
        kind: 'tasks.ended',
        subject: { type: TASK_SUBJECT_TYPE, id: input.taskID },
        open: { ...open },
        payload: {},
      });

      return { kind: 'stopped' };
    },
  });
}
