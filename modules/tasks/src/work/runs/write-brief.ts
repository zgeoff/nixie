import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { readEventWords } from '../../state/read-event-words.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { parseCreatedPayload } from '../state/parse-created-payload.ts';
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
  const words = await readEventWords(tx, task.created_event_id, parseCreatedPayload);

  await parts.messages.deliver(tx.wired, brief.threadID, 'brief', {
    key: 'brief',
    value: { text: words?.brief ?? '' },
    copies: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    wake: brief.wakes,
  });
}
