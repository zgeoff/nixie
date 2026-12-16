import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { TASK_SUBJECT_TYPE } from '../constants.ts';
import { parseTaskIDInput } from '../inputs/parse-task-id-input.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import { toThreadID } from '../to-thread-id.ts';
import type { EraseTranscript, ForgetTaskOutput, TaskIDInput } from '../types.ts';

// Erases the task's name, brief and replies, every copy of them, such as its report in the main
// thread, and its transcript. A running task stops, because its row goes with its start.
export function buildForgetTask(
  eraseTranscript: EraseTranscript,
): Operation<TaskIDInput, ForgetTaskOutput> {
  return operation<TaskIDInput, ForgetTaskOutput>({
    parse: parseTaskIDInput,
    run(tx, input) {
      if (readTaskRow(tx, input.taskID) === null) {
        return { kind: 'not-found' };
      }

      tx.erase({ subject: { type: TASK_SUBJECT_TYPE, id: input.taskID } });

      eraseTranscript(tx, toThreadID(input.taskID));

      return { kind: 'forgotten' };
    },
  });
}
