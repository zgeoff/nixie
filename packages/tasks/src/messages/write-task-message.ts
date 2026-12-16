import type { Reference, WriteTx } from '@heynixie/core';
import { match } from 'ts-pattern';
import { CONVERSATION_ID, TASK_SUBJECT_TYPE } from '../constants.ts';
import { readEventText } from '../state/read-event-text.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type {
  Deliver,
  MessageTaskOutput,
  ReadLastOwnerMessageAtMs,
  SendTaskMessageInput,
  TaskLimitedOpen,
  TaskMessagedOpen,
  TaskMessagedPayload,
} from '../types.ts';
import { pickMessagePlan } from './pick-message-plan.ts';
import { readConversationHop } from './read-conversation-hop.ts';
import { readTaskHop } from './read-task-hop.ts';

export interface MessagePorts {
  readonly deliver: Deliver;
  readonly hopLimit: number;
  readonly readLastOwnerMessageAtMs: ReadLastOwnerMessageAtMs;
}

// A message to a task is kept on the task's record, and one to the main thread is delivered at
// once. A task's message copies its sender, so forgetting the sender erases it everywhere.
export function writeTaskMessage(
  tx: WriteTx,
  ports: MessagePorts,
  request: SendTaskMessageInput,
): MessageTaskOutput {
  const conversation = readConversationHop(tx, ports.readLastOwnerMessageAtMs(tx));
  const sender = request.from === CONVERSATION_ID ? null : readTaskRow(tx, request.from);

  if (request.from !== CONVERSATION_ID && sender?.state !== 'running') {
    return {
      kind: 'refused',
      reason: 'sender-ended',
      sentence: 'This task has ended, so nixie sent nothing for it.',
    };
  }

  const receiver = request.to === CONVERSATION_ID ? null : readTaskRow(tx, request.to);

  const plan = pickMessagePlan(
    { from: request.from, to: request.to, wake: request.wake ?? true },
    {
      senderHop: sender === null ? conversation.hop : readTaskHop(tx, sender),
      receiver: request.to === CONVERSATION_ID ? CONVERSATION_ID : (receiver?.state ?? null),
      isLimitTold: conversation.isLimitTold,
      hopLimit: ports.hopLimit,
    },
  );

  if (plan.kind === 'refused') {
    return { kind: 'refused', reason: plan.reason, sentence: renderRefusal(plan.reason) };
  }

  const senderSubject = { type: TASK_SUBJECT_TYPE, id: request.from };
  const receiverSubject = { type: TASK_SUBJECT_TYPE, id: request.to };
  const subject = request.to === CONVERSATION_ID ? senderSubject : receiverSubject;

  const references: Reference[] =
    sender !== null && request.to !== CONVERSATION_ID
      ? [{ role: 'copies', target: senderSubject }]
      : [];

  const open: TaskMessagedOpen = {
    from: request.from,
    to: request.to,
    hop: plan.hop,
    state: plan.state,
    wakes: plan.wakes,
  };

  const payload: TaskMessagedPayload = { text: request.text };

  const messaged = tx.append({
    kind: 'tasks.messaged',
    subject,
    references,
    open: { ...open },
    payload: { ...payload },
  });

  const name = readTaskName(tx, sender?.task_id ?? null);

  if (request.to === CONVERSATION_ID && plan.state === 'sent') {
    writeDelivery(tx, ports.deliver, {
      key: `message:${messaged.eventID}`,
      text: `Message from the task "${name}":\n\n${request.text}`,
      source: senderSubject,
    });
  }

  if (plan.tellsOwner) {
    const limitSubject = sender === null ? receiverSubject : senderSubject;
    const limited: TaskLimitedOpen = { hop: plan.hop };

    const notice = tx.append({
      kind: 'tasks.limited',
      subject: limitSubject,
      open: { ...limited },
      payload: {},
    });

    writeDelivery(tx, ports.deliver, {
      key: `limit:${notice.eventID}`,
      text: renderLimitNotice(ports.hopLimit),
      source: limitSubject,
    });
  }

  return {
    kind: 'sent',
    messageID: messaged.eventID,
    hop: plan.hop,
    woke: plan.wakes,
    hold: plan.hold,
  };
}

function renderRefusal(reason: 'self' | 'not-found' | 'ended'): string {
  return match(reason)
    .with('self', () => 'A task cannot message itself.')
    .with('not-found', () => 'No task has that ID. Check the ID with tasks_list.')
    .with('ended', () => 'That task has ended, so it reads no more messages.')
    .exhaustive();
}

function readTaskName(tx: WriteTx, taskID: string | null): string {
  if (taskID === null) {
    return CONVERSATION_ID;
  }

  const row = readTaskRow(tx, taskID);

  return (row === null ? null : readEventText(tx, row.started_event_id, 'name')) ?? taskID;
}

// A wait rolls the message back with the call, so nothing is half sent.
function writeDelivery(tx: WriteTx, deliver: Deliver, item: Parameters<Deliver>[1]): void {
  const received = deliver(tx, item);

  if (received.kind === 'wait') {
    throw new Error(`the main thread asked message ${item.key} to wait: ${received.reason}`);
  }
}

function renderLimitNotice(hopLimit: number): string {
  return (
    `Tasks and you passed ${hopLimit} messages in a row without the owner writing. Until the ` +
    'owner writes, nixie keeps task messages from you and wakes no task with a message. Tell ' +
    'the owner, and ask whether the work should go on.'
  );
}
