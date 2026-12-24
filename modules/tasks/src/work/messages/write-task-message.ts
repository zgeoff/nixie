import type { ApplyTx, ReadTx, SubjectRef } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { MessageSent } from '../operations/message-sent.ts';
import { readTaskName } from '../state/read-task-name.ts';
import type { TaskParts } from '../types.ts';
import { buildMessageRefusal } from './build-message-refusal.ts';
import type { RefusedMessage } from './build-message-refusal.ts';
import { readMessageReceiver } from './read-message-receiver.ts';
import { renderHeldNote } from './render-held-note.ts';
import { writeTaskWoken } from './write-task-woken.ts';

export interface TaskMessage {
  // The task that sends it, or null for the conversation or the user.
  readonly from: TaskItemRow | null;

  // A task's ID, or conversation.
  readonly to: string;
  readonly text: string;
  readonly wake: boolean;

  // The zone of the device it was written on, for one from the user.
  readonly zone?: string;
}

type Sent = MessageSent | RefusedMessage;

// Sends a message from the thread that acts, or from the user when no thread does, to the thread that
// works for the receiver. The threads service counts the messages that threads wake each other with.
export async function writeTaskMessage(
  tx: ApplyTx<TasksScope, never>,
  parts: TaskParts,
  message: TaskMessage,
): Promise<Sent> {
  const receiver = await readMessageReceiver(tx, message);

  if (receiver.kind === 'refused') {
    return receiver;
  }

  const threadID = tx.action.cause.findLast((one) => one.type === THREAD_SUBJECT_TYPE)?.id;

  const delivery = {
    key: tx.action.id,
    copies: [toTaskRef(message.from?.task_id), toTaskRef(receiver.task?.task_id)].flat(),
    wake: message.wake,
    from: threadID === undefined ? { action: tx.action } : { thread: threadID },
  };

  const delivered =
    message.from === null
      ? await parts.messages.deliver(tx.wired, receiver.threadID, 'text', {
          ...delivery,
          value: {
            text: message.text,
            ...(message.zone === undefined ? {} : { zone: message.zone }),
          },
        })
      : await parts.messages.deliver(tx.wired, receiver.threadID, 'said', {
          ...delivery,
          value: { name: await readTaskName(tx, message.from), text: message.text },
        });

  if (delivered.kind !== 'accepted') {
    const reason = delivered.kind === 'ended' ? 'ended' : 'not-found';

    return buildMessageRefusal(reason);
  }

  if (receiver.task !== undefined && delivered.wakes) {
    await writeTaskWoken(tx, receiver.task);
  }

  const isHeld = message.wake && !delivered.wakes;

  return {
    kind: 'sent',
    messageID: delivered.messageID,
    woke: delivered.wakes,
    note: isHeld
      ? renderHeldNote({
          to: await readReceiverName(tx, receiver.task),
          times: parts.options.wakeLimit,
          ownerName: parts.options.ownerName,
        })
      : null,
  };
}

function toTaskRef(taskID: string | undefined): readonly SubjectRef[] {
  return taskID === undefined ? [] : [{ type: TASK_SUBJECT_TYPE, id: taskID }];
}

async function readReceiverName(
  tx: ReadTx<TasksScope>,
  task: TaskItemRow | undefined,
): Promise<string> {
  return task === undefined ? 'the conversation' : `"${await readTaskName(tx, task)}"`;
}
