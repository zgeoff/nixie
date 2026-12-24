import type { ApplyTx, SubjectRef } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { CONVERSATION_ID, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { MessageRefusal } from '../operations/message-refusal.ts';
import type { MessageSent } from '../operations/message-sent.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import { toTaskThreadID } from '../state/to-task-thread-id.ts';
import type { TaskParts } from '../types.ts';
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

type Sent = MessageSent | { readonly kind: 'refused'; readonly refusal: MessageRefusal };

// Sends a message from the thread that acts, or from the user when no thread does, to the thread that
// works for the receiver. The threads service counts the messages that threads wake each other with.
export async function writeTaskMessage(
  tx: ApplyTx<TasksScope, never>,
  parts: TaskParts,
  message: TaskMessage,
): Promise<Sent> {
  if (message.from?.task_id === message.to) {
    return refuseMessage('self');
  }

  const receiver = await readReceiver(tx, message.to);

  if (receiver.kind === 'none') {
    return refuseMessage(receiver.reason);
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

    return refuseMessage(reason);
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
          to: receiver.name,
          times: parts.options.wakeLimit,
          ownerName: parts.options.ownerName,
        })
      : null,
  };
}

// A refusal outlives a forget of the task it names, so it never holds the task's name.
function refuseMessage(reason: Exclude<MessageRefusal['kind'], 'sender-ended'>): Sent {
  const sentence = match(reason)
    .with('self', () => 'A task cannot message itself.')
    .with('not-found', () => 'No task has that ID. Check the ID with tasks_list.')
    .with(
      'ended',
      () => 'That task has ended and takes no messages; start a new task for more work',
    )
    .with(
      'resting',
      () =>
        'That task starts fresh each time, and none of its runs works now, so nothing would read the message. For a task you can talk to between runs, create an ongoing one.',
    )
    .exhaustive();

  return { kind: 'refused', refusal: { kind: reason, sentence } };
}

type Receiver =
  | {
      readonly kind: 'thread';
      readonly threadID: string;
      readonly name: string;
      readonly task?: TaskItemRow;
    }
  | { readonly kind: 'none'; readonly reason: 'not-found' | 'ended' | 'resting' };

async function readReceiver(tx: ApplyTx<TasksScope, never>, to: string): Promise<Receiver> {
  if (to === CONVERSATION_ID) {
    return { kind: 'thread', threadID: CONVERSATION_ID, name: 'the conversation' };
  }

  const task = await readTask(tx, to);

  if (task?.state !== 'open') {
    return { kind: 'none', reason: task === null ? 'not-found' : 'ended' };
  }

  const name = `"${await readTaskName(tx, task)}"`;

  if (task.is_ongoing === 1) {
    return { kind: 'thread', threadID: toTaskThreadID(to, null), name, task };
  }

  const [run] = await readOpenRuns(tx, to);

  return run === undefined
    ? { kind: 'none', reason: 'resting' }
    : { kind: 'thread', threadID: run.thread_id, name, task };
}

function toTaskRef(taskID: string | undefined): readonly SubjectRef[] {
  return taskID === undefined ? [] : [{ type: TASK_SUBJECT_TYPE, id: taskID }];
}
