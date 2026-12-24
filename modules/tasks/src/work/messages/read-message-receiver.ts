import type { ReadTx } from '@heynixie/kernel';
import { CONVERSATION_ID } from '../../constants.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { buildMessageRefusal } from './build-message-refusal.ts';
import type { RefusedMessage } from './build-message-refusal.ts';

// home is the thread that reports go to.
export type MessageReceiver =
  | { readonly kind: 'home'; readonly threadID: string }
  | { readonly kind: 'task'; readonly threadID: string; readonly task: TaskItem }

  // A task that starts fresh each time and doesn't work now, whose next start reads it.
  | { readonly kind: 'between-starts'; readonly task: TaskItem }
  | RefusedMessage;

interface MessageEnds {
  readonly from: Pick<TaskItemRow, 'task_id'> | null;
  readonly to: string;
}

// Who would read the message, or why nobody would.
export async function readMessageReceiver(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  message: MessageEnds,
): Promise<MessageReceiver> {
  const to = message.to;

  if (message.from?.task_id === to) {
    return buildMessageRefusal('self');
  }

  if (to === CONVERSATION_ID) {
    return { kind: 'home', threadID: parts.options.threadID };
  }

  const task = await readTask(tx, to);

  if (task?.state !== 'open') {
    const reason = task === null ? 'not-found' : 'ended';

    return buildMessageRefusal(reason);
  }

  if (task.thread_id !== null) {
    return { kind: 'task', threadID: task.thread_id, task };
  }

  const [run] = await readOpenRuns(tx, to);

  return run === undefined
    ? { kind: 'between-starts', task }
    : { kind: 'task', threadID: run.thread_id, task };
}
