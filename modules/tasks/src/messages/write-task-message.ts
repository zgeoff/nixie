import type { Deliver, DeliveryItem } from '@heynixie/agent';
import type { WiredReadPort, WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { CONVERSATION_ID, TASK_SUBJECT_TYPE } from '../constants.ts';
import { readEventText } from '../state/read-event-text.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { TaskRuns } from '../thread/create-task-runs.ts';
import type { MessageHold, TaskMessagedClear, TasksScope } from '../types.ts';
import { pickMessagePlan } from './pick-message-plan.ts';
import { readConversationHop } from './read-conversation-hop.ts';
import { readTaskHop } from './read-task-hop.ts';

export interface MessagePorts {
  readonly runs: TaskRuns | null;
  readonly deliver: Deliver;
  readonly hopLimit: number;
  readonly readLastOwnerMessageAtMs: WiredReadPort<[], number | null>;
}

export interface MessageRequest {
  // A task's ID, or conversation for the main thread.
  readonly from: string;
  readonly to: string;
  readonly text: string;
  readonly wake?: boolean | undefined;
}

type MessageRefusalReason = 'self' | 'not-found' | 'ended' | 'sender-ended';

export type MessageResult =
  | {
      readonly kind: 'sent';
      readonly messageID: string;
      readonly hop: number;
      readonly woke: boolean;
      readonly hold: MessageHold | null;
    }
  | {
      readonly kind: 'refused';
      readonly reason: MessageRefusalReason;
      readonly sentence: string;
    };

// A message to a task is kept on the task's record, and one to the main thread is delivered at
// once. A task's message copies its sender, so forgetting the sender erases it everywhere.
export async function writeTaskMessage(
  tx: WriteTx<TasksScope>,
  ports: MessagePorts,
  request: MessageRequest,
): Promise<MessageResult> {
  const ownerAtMs = await ports.readLastOwnerMessageAtMs(tx.wired);
  const conversation = await readConversationHop(tx, ownerAtMs);

  const isFromMain = request.from === CONVERSATION_ID;
  const sender = isFromMain ? null : await readTaskRow(tx, request.from);

  if (!isFromMain && sender?.state !== 'running') {
    return {
      kind: 'refused',
      reason: 'sender-ended',
      sentence: 'This task has ended, so nixie sent nothing for it.',
    };
  }

  const isToMain = request.to === CONVERSATION_ID;
  const receiver = isToMain ? null : await readTaskRow(tx, request.to);

  const plan = pickMessagePlan(
    { from: request.from, to: request.to, wake: request.wake ?? true },
    {
      senderHop: sender === null ? conversation.hop : await readTaskHop(tx, sender),
      receiver: isToMain ? CONVERSATION_ID : (receiver?.state ?? null),
      isLimitTold: conversation.isLimitTold,
      hopLimit: ports.hopLimit,
    },
  );

  if (plan.kind === 'refused') {
    return { kind: 'refused', reason: plan.reason, sentence: renderRefusal(plan.reason) };
  }

  const senderSubject = { type: TASK_SUBJECT_TYPE, id: request.from } as const;
  const receiverSubject = { type: TASK_SUBJECT_TYPE, id: request.to } as const;

  const references =
    sender !== null && !isToMain ? [{ role: 'copies' as const, target: senderSubject }] : [];

  const clear: TaskMessagedClear = {
    from: request.from,
    to: request.to,
    hop: plan.hop,
    state: plan.state,
    wakes: plan.wakes,
  };

  const messaged = await tx.append({
    kind: 'tasks.messaged',
    subject: isToMain ? senderSubject : receiverSubject,
    references,
    clear: { ...clear },
    payload: { text: request.text },
  });

  if (!isToMain) {
    await ports.runs?.tell(tx, request.to, {
      key: `message:${messaged.eventID}`,
      text: request.text,
      sender: isFromMain ? CONVERSATION_ID : request.from,
      copies: sender === null ? [] : [senderSubject],
      wake: plan.wakes,
    });
  }

  if (isToMain && plan.state === 'sent') {
    const name = await readTaskName(tx, sender?.task_id ?? null);

    await writeDelivery(tx, ports.deliver, {
      key: `message:${messaged.eventID}`,
      text: `Message from the task "${name}":\n\n${request.text}`,
      source: senderSubject,
    });
  }

  if (plan.tellsOwner) {
    const limitSubject = sender === null ? receiverSubject : senderSubject;

    const notice = await tx.append({
      kind: 'tasks.limited',
      subject: limitSubject,
      clear: { hop: plan.hop },
    });

    await writeDelivery(tx, ports.deliver, {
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

// A refusal outlives a forget of the task it names, so it never holds the task's name.
function renderRefusal(reason: 'self' | 'not-found' | 'ended'): string {
  return match(reason)
    .with('self', () => 'A task cannot message itself.')
    .with('not-found', () => 'No task has that ID. Check the ID with tasks_list.')
    .with(
      'ended',
      () => 'That task has ended and takes no messages; start a new task for more work',
    )
    .exhaustive();
}

async function readTaskName(tx: WriteTx<TasksScope>, taskID: string | null): Promise<string> {
  if (taskID === null) {
    return CONVERSATION_ID;
  }

  const row = await readTaskRow(tx, taskID);

  return (row === null ? null : await readEventText(tx, row.started_event_id, 'name')) ?? taskID;
}

// A wait rolls the message back with the call, so nothing is half sent.
export async function writeDelivery(
  tx: WriteTx<TasksScope>,
  deliver: Deliver,
  item: DeliveryItem,
): Promise<void> {
  const received = await deliver(tx.wired, item);

  if (received.kind === 'wait') {
    throw new Error(`the main thread asked ${item.key} to wait: ${received.reason}`);
  }
}

function renderLimitNotice(hopLimit: number): string {
  return (
    `Tasks and you passed ${hopLimit} messages in a row without the owner writing. Until the ` +
    'owner writes, nixie keeps task messages from you and wakes no task with a message. Tell ' +
    'the owner, and ask whether the work should go on.'
  );
}
