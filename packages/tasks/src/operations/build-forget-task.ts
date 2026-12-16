import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { parseTaskIDInput } from '../inputs/parse-task-id-input.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import { writeTaskForget } from '../thread/write-task-forget.ts';
import type { TaskForgetPorts } from '../thread/write-task-forget.ts';
import type { ForgetTaskOutput, TaskIDInput } from '../types.ts';

// Erases the task's name, brief and replies, every copy of them, such as its report in the main
// thread, and its transcript. A running task stops, because its row goes with its start.
export function buildForgetTask(ports: TaskForgetPorts): Operation<TaskIDInput, ForgetTaskOutput> {
  return operation<TaskIDInput, ForgetTaskOutput>({
    parse: parseTaskIDInput,
    run(tx, input) {
      const row = readTaskRow(tx, input.taskID);

      if (row === null) {
        return { kind: 'not-found' };
      }

      if (row.job_id !== null) {
        return { kind: 'belongs-to-job', jobID: row.job_id };
      }

      writeTaskForget(tx, ports, input.taskID);

      return { kind: 'forgotten' };
    },
  });
}
