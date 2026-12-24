import type { ReadTx } from '@heynixie/kernel';
import { CONVERSATION_ID } from '../../constants.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import { toTaskThreadID } from '../state/to-task-thread-id.ts';
import { buildMessageRefusal } from './build-message-refusal.ts';
import type { RefusedMessage } from './build-message-refusal.ts';

export type MessageReceiver =
  | {
      readonly kind: 'thread';
      readonly threadID: string;
      readonly name: string;
      readonly task?: TaskItemRow;

      // The run that hears it, for a task that hears nothing between runs.
      readonly runID?: string;
    }
  | RefusedMessage;

interface MessageEnds {
  readonly from: Pick<TaskItemRow, 'task_id'> | null;
  readonly to: string;
}

// The thread that works for the receiver, or why nothing there would read a message.
export async function readMessageReceiver(
  tx: ReadTx<TasksScope>,
  message: MessageEnds,
): Promise<MessageReceiver> {
  const to = message.to;

  if (message.from?.task_id === to) {
    return buildMessageRefusal('self');
  }

  if (to === CONVERSATION_ID) {
    return { kind: 'thread', threadID: CONVERSATION_ID, name: 'the conversation' };
  }

  const task = await readTask(tx, to);

  if (task?.state !== 'open') {
    const reason = task === null ? 'not-found' : 'ended';

    return buildMessageRefusal(reason);
  }

  const name = `"${await readTaskName(tx, task)}"`;

  if (task.is_ongoing === 1) {
    return { kind: 'thread', threadID: toTaskThreadID(to, null), name, task };
  }

  const [run] = await readOpenRuns(tx, to);

  return run === undefined
    ? buildMessageRefusal('resting')
    : { kind: 'thread', threadID: run.thread_id, name, task, runID: run.run_id };
}
