import type { ApplyTx, ReadTx, SubjectRef } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { CONVERSATION_ID, MESSAGE_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { readAnsweredAsks } from '../asks/read-answered-asks.ts';
import { writeAsksAnswered } from '../asks/write-asks-answered.ts';
import { TASK_KINDS } from '../constants.ts';
import type { MessageSent } from '../operations/message-sent.ts';
import { readTaskName } from '../state/read-task-name.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { buildMessageRefusal } from './build-message-refusal.ts';
import type { RefusedMessage } from './build-message-refusal.ts';
import { readMessageReceiver } from './read-message-receiver.ts';
import type { MessageReceiver } from './read-message-receiver.ts';
import { renderHeldNote } from './render-held-note.ts';
import { writeTaskWoken } from './write-task-woken.ts';

export interface TaskMessage {
  // The task that sends it, or null for the conversation or the user.
  readonly from: TaskItem | null;

  // A task's ID, or conversation.
  readonly to: string;
  readonly text: string;
  readonly wake: boolean;

  // Whether the sender waits for an answer, which nobody gives between starts.
  readonly asks: boolean;

  // The zone of the device it was written on, for one from the user.
  readonly zone?: string;
}

type Sent = MessageSent | RefusedMessage;

// Sends a message from the thread that acts, or from the user when no thread does, to the thread that
// works for the receiver, or keeps it for the receiver's next start. The threads service counts the
// messages that threads wake each other with.
export async function writeTaskMessage(
  tx: ApplyTx<TasksScope, never>,
  parts: TaskParts,
  message: TaskMessage,
): Promise<Sent> {
  const receiver = await readMessageReceiver(tx, parts, message);

  return match(receiver)
    .returnType<Promise<Sent>>()
    .with({ kind: 'refused' }, (refused) => Promise.resolve(refused))
    .with({ kind: 'between-starts' }, (resting) =>
      message.asks
        ? Promise.resolve(buildMessageRefusal('resting'))
        : writeKept(tx, message, resting.task),
    )
    .with({ kind: 'home' }, { kind: 'task' }, (reader) =>
      writeDelivered(tx, parts, message, reader),
    )
    .exhaustive();
}

async function writeKept(
  tx: ApplyTx<TasksScope, never>,
  message: TaskMessage,
  task: TaskItem,
): Promise<MessageSent> {
  const isFromUser = findAskingThread(tx.action.cause) === null;

  const kept = await tx.append({
    kind: TASK_KINDS.messageKept,
    subject: { type: TASK_SUBJECT_TYPE, id: task.task_id },
    references: toTaskRefs(message.from).map((target) => ({ role: 'copies', target })),
    clear: {
      from: message.from?.task_id ?? null,
      by: message.from === null ? pickSenderKind(isFromUser) : 'task',
      actionID: tx.action.id,
    },
    payload: {
      text: message.text,
      ...(message.zone === undefined ? {} : { zone: message.zone }),
    },
  });

  return {
    kind: 'sent',
    messageID: kept.eventID,
    woke: false,
    note: 'This task starts fresh each time, and it is not working now. Its next start reads the message.',
  };
}

function toTaskRefs(task: TaskItem | null): readonly SubjectRef[] {
  return task === null ? [] : [{ type: TASK_SUBJECT_TYPE, id: task.task_id }];
}

function pickSenderKind(isFromUser: boolean): 'thread' | 'user' {
  return isFromUser ? 'user' : 'thread';
}

async function writeDelivered(
  tx: ApplyTx<TasksScope, never>,
  parts: TaskParts,
  message: TaskMessage,
  receiver: Extract<MessageReceiver, { readonly kind: 'home' | 'task' }>,
): Promise<Sent> {
  const threadID = findAskingThread(tx.action.cause);
  const task = receiver.kind === 'task' ? receiver.task : null;

  const answered =
    task === null
      ? []
      : await readAnsweredAsks(tx, task.task_id, {
          isUser: message.from === null && threadID === null,
          asked: message.from?.task_id ?? CONVERSATION_ID,
        });

  // A task that waits for an answer wakes for it, whatever its sender chose.
  const isWaking = message.wake || answered.length > 0;

  const delivery = {
    key: tx.action.id,
    copies: [...toTaskRefs(message.from), ...toTaskRefs(task)],
    wake: isWaking,
    from: threadID === null ? { action: tx.action } : { thread: threadID },
  };

  const type = task === null ? 'said' : 'told';

  const delivered =
    message.from === null
      ? await parts.messages.deliver(tx.wired, receiver.threadID, 'text', {
          ...delivery,
          value: {
            text: message.text,
            ...(message.zone === undefined ? {} : { zone: message.zone }),
          },
        })
      : await parts.messages.deliver(tx.wired, receiver.threadID, type, {
          ...delivery,
          value: { name: await readTaskName(tx, message.from), text: message.text },
        });

  if (delivered.kind !== 'accepted') {
    const reason = delivered.kind === 'ended' ? 'ended' : 'not-found';

    return buildMessageRefusal(reason);
  }

  if (threadID !== null && !delivered.wakes) {
    await writeMessageUnwoken(tx, task ?? message.from, delivered.messageID);
  }

  if (task !== null) {
    await writeAsksAnswered(tx, answered, {
      why: threadID === null ? 'user-wrote' : 'answered',
      isUnheard: !delivered.wakes,
    });

    if (delivered.wakes) {
      await writeTaskWoken(tx, task);
    }
  }

  return {
    kind: 'sent',
    messageID: delivered.messageID,
    woke: delivered.wakes,
    note:
      isWaking && !delivered.wakes
        ? renderHeldNote({
            to: await readReceiverName(tx, task),
            times: parts.options.wakeLimit,
            ownerName: parts.options.ownerName,
          })
        : null,
  };
}

// Keeps that a message woke nobody, which the thread's own record of it doesn't say.
async function writeMessageUnwoken(
  tx: ApplyTx<TasksScope, never>,
  task: TaskItem | null,
  messageID: string,
): Promise<void> {
  invariant(task !== null, 'a message between threads has a task at one end');

  await tx.append({
    kind: TASK_KINDS.messageUnwoken,
    subject: { type: TASK_SUBJECT_TYPE, id: task.task_id },
    references: [{ role: 'copies', target: { type: MESSAGE_SUBJECT_TYPE, id: messageID } }],
    clear: { messageID },
  });
}

async function readReceiverName(tx: ReadTx<TasksScope>, task: TaskItem | null): Promise<string> {
  return task === null ? 'the conversation' : `"${await readTaskName(tx, task)}"`;
}
