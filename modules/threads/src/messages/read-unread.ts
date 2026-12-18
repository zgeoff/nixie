import type { PayloadOpened, ReadTx } from '@heynixie/kernel';
import type { Selectable } from 'kysely';
import type { AnyMessageType, Message, Sender, ThreadsScope, ThreadsTables } from '../types.ts';
import { typeKey } from './message-type.ts';

export interface PastQuery {
  readonly threadID: string;
  readonly afterMessageID: string | null;
  readonly limit: number;
}

// The messages no step has taken, oldest first, with what each says, or null once that was erased.
export async function readUnread(
  tx: ReadTx<ThreadsScope>,
  threadID: string,
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<readonly Message[]> {
  const rows = await tx.db
    .selectFrom('threads_messages')
    .selectAll()
    .where('thread_id', '=', threadID)
    .where('state', '=', 'unread')
    .orderBy('seq')
    .execute();

  return openMessages(tx, rows, types);
}

// What the thread heard and said, oldest first, after one message. A message it has yet to take, or
// one it got another way, is no part of it.
export async function readPast(
  tx: ReadTx<ThreadsScope>,
  query: PastQuery,
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<readonly Message[]> {
  const after =
    query.afterMessageID === null
      ? undefined
      : await tx.db
          .selectFrom('threads_messages')
          .select('seq')
          .where('message_id', '=', query.afterMessageID)
          .executeTakeFirst();

  const rows = await tx.db
    .selectFrom('threads_messages')
    .selectAll()
    .where('thread_id', '=', query.threadID)
    .where('state', '=', 'taken')
    .where('seq', '>', after?.seq ?? 0)
    .orderBy('seq')
    .limit(query.limit)
    .execute();

  return openMessages(tx, rows, types);
}

async function openMessages(
  tx: ReadTx<ThreadsScope>,
  rows: readonly Selectable<ThreadsTables['threads_messages']>[],
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<readonly Message[]> {
  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  return rows.map((row) => toMessage(row, payloads.get(row.event_id), types));
}

export function toMessage(
  row: Selectable<ThreadsTables['threads_messages']>,
  payload: PayloadOpened | undefined,
  types: ReadonlyMap<string, AnyMessageType>,
): Message {
  return {
    id: row.message_id,
    type: row.type,
    value: payload?.kind === 'present' ? (payload.payload['value'] ?? null) : null,
    atMs: row.at_ms,
    from: toSender(row),
    answers: row.answers,
    [typeKey]: types.get(row.type) ?? null,
  };
}

function toSender(row: ThreadsTables['threads_messages']): Sender {
  if (row.from_kind === 'user' || row.from_kind === 'actor') {
    return { kind: row.from_kind, actorID: row.from_id, actionID: row.from_action_id ?? '' };
  }

  if (row.from_kind === 'self') {
    return { kind: 'thread', threadID: row.thread_id };
  }

  return row.from_kind === 'thread'
    ? { kind: 'thread', threadID: row.from_id }
    : { kind: 'feature', name: row.from_id };
}
