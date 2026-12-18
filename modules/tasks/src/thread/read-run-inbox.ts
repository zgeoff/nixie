import type { ThreadMessage } from '@heynixie/agent';
import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { sql } from 'kysely';
import { CONVERSATION_ID, TASK_SUBJECT_TYPE } from '../constants.ts';
import { findEventText } from '../state/find-event-text.ts';
import { readEventText } from '../state/read-event-text.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { TaskMessagesTable, TaskRow, TasksScope } from '../types.ts';
import type { InboxRead } from './build-task-thread.ts';

// Each run opens with the brief, from the owner's side, then the run's messages. Each transcript
// copy names what it copies, so a forget erases it. It only reads, so polling a thread writes nothing.
export async function readRunInbox(
  tx: ReadTx<TasksScope>,
  taskID: string,
  afterMessageID: string | null,
  limit: number,
): Promise<InboxRead> {
  const row = await readTaskRow(tx, taskID);

  if (row === null || row.state !== 'running') {
    return { read: { kind: 'unavailable', reason: 'the task has ended' }, runEventID: null };
  }

  const inbox = await readRunMessages(tx, row);

  const messages = [await readRunMessage(tx, row), ...inbox];
  const index = messages.findIndex((message) => message.messageID === afterMessageID);

  return {
    read: { kind: 'messages', messages: messages.slice(index + 1, index + 1 + limit) },
    runEventID: row.run_event_id,
  };
}

async function readRunMessages(tx: ReadTx<TasksScope>, row: TaskRow): Promise<ThreadMessage[]> {
  const found = await tx.db
    .selectFrom('tasks_messages')
    .selectAll()
    .where('to_task', '=', row.task_id)
    .where('run_event_id', '=', row.run_event_id)
    .where('state', '=', 'sent')
    .where('kind', '=', 'message')
    .orderBy(sql`rowid`)
    .execute();

  const texts = await tx.readPayloads(found.map((message) => message.message_id));
  const names = await readSenderNames(tx, found);

  return found.map((message) =>
    buildInboxMessage(row, message, {
      text: findEventText(texts.get(message.message_id), 'text'),
      senderName: names.get(message.from_task) ?? message.from_task,
    }),
  );
}

// The name of each task that sent one of the messages. A forgotten task, or one whose start is
// damaged, has none.
async function readSenderNames(
  tx: ReadTx<TasksScope>,
  messages: readonly TaskMessagesTable[],
): Promise<ReadonlyMap<string, string>> {
  const senderIDs = messages
    .filter((message) => findCopiedItem(message) === null && message.from_task !== CONVERSATION_ID)
    .map((message) => message.from_task);

  if (senderIDs.length === 0) {
    return new Map();
  }

  const rows = await tx.db
    .selectFrom('tasks_items')
    .select(['task_id', 'started_event_id'])
    .where('task_id', 'in', senderIDs)
    .execute();

  const payloads = await tx.readPayloads(rows.map((row) => row.started_event_id));

  return new Map(
    rows.flatMap((row) => {
      const name = findEventText(payloads.get(row.started_event_id), 'name');

      return name === null ? [] : [[row.task_id, name] as const];
    }),
  );
}

interface CopiedItem {
  readonly sender: string;
  readonly source: SubjectRef;
}

// An item another feature delivered copies the subject it names.
function findCopiedItem(message: TaskMessagesTable): CopiedItem | null {
  return message.sender === null || message.source_type === null || message.source_id === null
    ? null
    : {
        sender: message.sender,
        source: { type: message.source_type, id: message.source_id },
      };
}

// A message whose sender was forgotten still opens a turn, so the task never waits on a message it
// can't read.
const FORGOTTEN_TEXT = '(This message was forgotten.)';

interface InboxWords {
  readonly text: string | null;
  readonly senderName: string;
}

function buildInboxMessage(
  row: TaskRow,
  message: TaskMessagesTable,
  words: InboxWords,
): ThreadMessage {
  const text = words.text ?? FORGOTTEN_TEXT;
  const copied = findCopiedItem(message);

  if (copied !== null) {
    return {
      messageID: message.message_id,
      atMs: message.sent_at_ms,
      from: 'sender',
      sender: copied.sender,
      text,
      source: copied.source,
    };
  }

  const isMain = message.from_task === CONVERSATION_ID;

  // A forgotten message holds none of its sender's words, so its copy names the receiver. Naming
  // the forgotten sender would make every copy stale the moment the loop wrote it.
  const copies = isMain || words.text === null ? row.task_id : message.from_task;

  return {
    messageID: message.message_id,
    atMs: message.sent_at_ms,
    from: 'sender',
    messageType: 'task-messages',
    sender: isMain ? 'the main thread' : `the task "${words.senderName}"`,
    text,
    source: { type: TASK_SUBJECT_TYPE, id: copies },
  };
}

async function readRunMessage(tx: ReadTx<TasksScope>, row: TaskRow): Promise<ThreadMessage> {
  return {
    messageID: row.run_event_id,
    atMs: row.run_at_ms,
    from: 'owner',
    text: await readEventText(tx, row.started_event_id, 'brief'),
    source: { type: TASK_SUBJECT_TYPE, id: row.task_id },
  };
}
