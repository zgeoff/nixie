import type { ThreadMessage } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import { CONVERSATION_ID, TASK_SUBJECT_TYPE } from '../constants.ts';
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

  return Promise.all(found.map((message) => readInboxMessage(tx, row, message)));
}

// A message whose sender was forgotten still opens a turn, so the task never waits on a message it
// can't read.
const FORGOTTEN_TEXT = '(This message was forgotten.)';

async function readInboxMessage(
  tx: ReadTx<TasksScope>,
  row: TaskRow,
  message: TaskMessagesTable,
): Promise<ThreadMessage> {
  const text = await readEventText(tx, message.message_id, 'text');

  // An item another feature delivered copies the subject it names.
  if (message.sender !== null && message.source_type !== null && message.source_id !== null) {
    return {
      messageID: message.message_id,
      atMs: message.sent_at_ms,
      from: 'sender',
      sender: message.sender,
      text: text ?? FORGOTTEN_TEXT,
      source: { type: message.source_type, id: message.source_id },
    };
  }

  const isMain = message.from_task === CONVERSATION_ID;

  // A forgotten message holds none of its sender's words, so its copy names the receiver. Naming
  // the forgotten sender would make every copy stale the moment the loop wrote it.
  const copies = isMain || text === null ? row.task_id : message.from_task;

  return {
    messageID: message.message_id,
    atMs: message.sent_at_ms,
    from: 'sender',
    messageType: 'task-messages',
    sender: isMain
      ? 'the main thread'
      : `the task "${await readSenderName(tx, message.from_task)}"`,
    text: text ?? FORGOTTEN_TEXT,
    source: { type: TASK_SUBJECT_TYPE, id: copies },
  };
}

async function readSenderName(tx: ReadTx<TasksScope>, taskID: string): Promise<string> {
  const sender = await readTaskRow(tx, taskID);

  return (
    (sender === null ? null : await readEventText(tx, sender.started_event_id, 'name')) ?? taskID
  );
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
