import type { ReadTx } from '@heynixie/kernel';
import type { Message, MessageType, Sender, ThreadsScope, ThreadsTables } from '../types.ts';
import { typeKey } from './message-type.ts';

// The messages no step has taken, oldest first, with what each says, or null once that was erased.
export async function readUnread(
  tx: ReadTx<ThreadsScope>,
  threadID: string,
  types: ReadonlyMap<string, MessageType>,
): Promise<readonly Message[]> {
  const rows = await tx.db
    .selectFrom('threads_messages')
    .selectAll()
    .where('thread_id', '=', threadID)
    .where('state', '=', 'unread')
    .orderBy('seq')
    .execute();

  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  return rows.map((row) => {
    const payload = payloads.get(row.event_id);

    return {
      id: row.message_id,
      type: row.type,
      value: payload?.kind === 'present' ? (payload.payload['value'] ?? null) : null,
      atMs: row.at_ms,
      from: toSender(row),
      answers: row.answers,
      [typeKey]: types.get(row.type) ?? null,
    };
  });
}

function toSender(row: ThreadsTables['threads_messages']): Sender {
  if (row.from_kind === 'user' || row.from_kind === 'actor') {
    return { kind: row.from_kind, actorID: row.from_id, actionID: row.from_action_id ?? '' };
  }

  return row.from_kind === 'thread'
    ? { kind: 'thread', threadID: row.from_id }
    : { kind: 'feature', name: row.from_id };
}
