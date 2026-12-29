import type { ReadTx } from '@heynixie/kernel';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { AnyMessageType, Message, PastLimit, ThreadsScope } from '../types.ts';
import { collectPastLimit } from './collect-past-limit.ts';
import { readMessagePayload } from './read-message-payload.ts';
import { readOpenedMessages } from './read-opened-messages.ts';
import { readWakeTimes } from './read-wake-times.ts';
import { toMessage } from './to-message.ts';
import type { WakeLimit } from './write-delivery.ts';

export interface UnreadQuery {
  readonly threadID: string;

  // How many wakes in a row threads may give each other.
  readonly wakeLimit: WakeLimit;
}

// The messages no step has taken, oldest first, with what each says, or null once that was erased.
export async function readUnread(
  tx: ReadTx<ThreadsScope>,
  query: UnreadQuery,
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<readonly Message[]> {
  const rows = await tx.db
    .selectFrom('threads_messages')
    .selectAll()
    .where('thread_id', '=', query.threadID)
    .where('state', '=', 'unread')
    .orderBy('seq')
    .execute();

  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  const read = await Promise.all(
    rows.map(async (row) => ({
      row,
      said: await readMessagePayload(tx.wired, row, payloads.get(row.event_id), types),
    })),
  );

  const messages = read.map((one) => toMessage(one.row, one.said, types));

  const past = collectPastLimit(
    read.map((one) => ({
      messageID: one.row.message_id,
      senderID: one.row.from_id,
      isPastLimit: one.said?.isPastLimit === true,
    })),
  );

  if (past.length === 0) {
    return messages;
  }

  const thread = await readThreadRow(tx, query.threadID);

  // The thread keeps the message its last step came from, so only a step that something woke has one.
  const wokenBy =
    thread === null || thread.woken_by === null || thread.wakes_in_row_from === null
      ? null
      : await readWaker(tx, thread.wakes_in_row_from, types);

  const times = await readWakeTimes(tx.wired, query.wakeLimit);

  const hasRoom = thread !== null && thread.wakes_in_row < times;

  const limits = new Map<string, PastLimit>();

  for (const group of past) {
    const sender = await readThreadRow(tx, group.senderID);

    limits.set(group.messageID, {
      count: group.count,
      wokenBy,
      canReplyWake: hasRoom && sender !== null && sender.state !== 'ended',
    });
  }

  return messages.map((message) => {
    const pastLimit = limits.get(message.id);

    return pastLimit === undefined ? message : Object.assign(message, { pastLimit });
  });
}

async function readWaker(
  tx: ReadTx<ThreadsScope>,
  messageID: string,
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<Message | null> {
  const rows = await tx.db
    .selectFrom('threads_messages')
    .selectAll()
    .where('message_id', '=', messageID)
    .execute();

  const [waker] = await readOpenedMessages(tx, rows, types);

  return waker ?? null;
}
