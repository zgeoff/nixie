import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { readEventText } from '../../state/read-event-text.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import type { TaskParts } from '../types.ts';

interface BriefDelivery {
  readonly threadID: string;
  readonly wakes: boolean;
}

// The brief comes from the feature, so it starts a new count of messages between threads.
export async function writeBrief(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItemRow,
  brief: BriefDelivery,
): Promise<void> {
  const text = await readEventText(tx, task.created_event_id, 'brief');

  await parts.messages.deliver(tx.wired, brief.threadID, 'brief', {
    key: 'brief',
    value: { text: text ?? '' },
    copies: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    wake: brief.wakes,
  });
}
