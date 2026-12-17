import { operation } from '@heynixie/core';
import type { Operation, WriteTx } from '@heynixie/core';
import { CONVERSATION_ID, TASK_SUBJECT_TYPE } from '../constants.ts';
import { parseInboxInput } from '../inputs/parse-inbox-input.ts';
import { readEventText } from '../state/read-event-text.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { InboxInput, InboxOutput, TaskReadOpen, TaskRow, ThreadMessage } from '../types.ts';

// Each run opens with the brief, from the owner's side, since the assistant wrote it for the owner,
// and the run's messages follow. The brief's copy in the transcript copies the task, and a
// message's copies its sender while its words remain, so forgetting either erases it.
export function buildReadInbox(): Operation<InboxInput, InboxOutput> {
  return operation<InboxInput, InboxOutput>({
    parse: parseInboxInput,
    run(tx, input) {
      const row = readTaskRow(tx, input.taskID);

      if (row === null || row.state !== 'running') {
        return { kind: 'ended' };
      }

      const inbox = readRunInbox(tx, row);
      const messages = [readRunMessage(tx, row), ...inbox];
      const index = messages.findIndex((message) => message.messageID === input.afterMessageID);
      const newest = inbox.at(-1)?.messageID;

      if (newest !== undefined && newest !== row.read_message_id) {
        const open: TaskReadOpen = { runEventID: row.run_event_id, messageID: newest };

        tx.append({
          kind: 'tasks.read',
          subject: { type: TASK_SUBJECT_TYPE, id: row.task_id },
          open: { ...open },
          payload: {},
        });
      }

      return {
        kind: 'messages',
        runEventID: row.run_event_id,
        messages: messages.slice(index + 1),
      };
    },
  });
}

// A message whose sender was forgotten still opens a turn, so the task never waits on a message it
// can't read.
const FORGOTTEN_TEXT = '(This message was forgotten.)';

function readRunInbox(tx: WriteTx, row: TaskRow): ThreadMessage[] {
  return tx
    .all(
      `SELECT message_id, from_task, sent_at_ms FROM tasks_messages
        WHERE to_task = ? AND run_event_id = ? AND state = 'sent' AND kind = 'message'
        ORDER BY rowid`,
      row.task_id,
      row.run_event_id,
    )
    .flatMap((found): ThreadMessage[] => {
      const messageID = found['message_id'];
      const from = found['from_task'];
      const atMs = found['sent_at_ms'];

      if (typeof messageID !== 'string' || typeof from !== 'string' || typeof atMs !== 'number') {
        return [];
      }

      const isMain = from === CONVERSATION_ID;
      const text = readEventText(tx, messageID, 'text');

      // A forgotten message holds none of its sender's words, so its copy names the receiver. Naming
      // the forgotten sender would make every copy stale the moment the loop wrote it.
      const copies = isMain || text === null ? row.task_id : from;

      return [
        {
          messageID,
          atMs,
          from: 'sender',
          sender: isMain ? 'the main thread' : `the task "${readSenderName(tx, from)}"`,
          text: text ?? FORGOTTEN_TEXT,
          source: { type: TASK_SUBJECT_TYPE, id: copies },
        },
      ];
    });
}

function readSenderName(tx: WriteTx, taskID: string): string {
  const sender = readTaskRow(tx, taskID);

  return (sender === null ? null : readEventText(tx, sender.started_event_id, 'name')) ?? taskID;
}

function readRunMessage(tx: WriteTx, row: TaskRow): ThreadMessage {
  return {
    messageID: row.run_event_id,
    atMs: row.run_at_ms,
    from: 'owner',
    text: readEventText(tx, row.started_event_id, 'brief'),
    source: { type: TASK_SUBJECT_TYPE, id: row.task_id },
  };
}
