import type { Impact, ReadTx } from '@heynixie/kernel';
import { CHANGES_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import type { TaskParts } from '../types.ts';
import { readMessageReceiver } from './read-message-receiver.ts';

// A message uses the task that reads it, so a card about it closes once nothing would read it.
export async function readMessageImpact(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  to: string,
): Promise<Impact> {
  const receiver = await readMessageReceiver(tx, parts, { from: null, to });

  return receiver.kind === 'task' || receiver.kind === 'between-starts'
    ? { ...CHANGES_TASKS, uses: [{ type: TASK_SUBJECT_TYPE, id: receiver.task.task_id }] }
    : CHANGES_TASKS;
}
