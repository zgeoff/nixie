import type { Parsed } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';
import type { TaskIDInput } from '../types.ts';

export function parseTaskIDInput(input: unknown): Parsed<TaskIDInput> {
  const taskID = isRecord(input) ? input['taskID'] : undefined;

  if (typeof taskID !== 'string' || taskID === '') {
    return { kind: 'invalid', issue: 'set taskID to an ID that tasks_list gives' };
  }

  return { kind: 'valid', input: { taskID } };
}
