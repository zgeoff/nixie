import type { Impact, ReadTx } from '@heynixie/kernel';
import { CHANGES_TASKS, RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { readMessageReceiver } from './read-message-receiver.ts';

// A message uses the task that reads it, and the run that does when the task hears nothing between
// runs, so a card about it closes once nothing would read it.
export async function readMessageImpact(tx: ReadTx<TasksScope>, to: string): Promise<Impact> {
  const receiver = await readMessageReceiver(tx, { from: null, to });

  if (receiver.kind === 'refused' || receiver.task === undefined) {
    return CHANGES_TASKS;
  }

  return {
    ...CHANGES_TASKS,
    uses: [
      { type: TASK_SUBJECT_TYPE, id: receiver.task.task_id },
      ...(receiver.runID === undefined
        ? []
        : [{ type: RUN_SUBJECT_TYPE, id: receiver.runID } as const]),
    ],
  };
}
