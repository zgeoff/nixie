import type { PayloadOpened, ReadTx } from '@heynixie/kernel';
import type { Selectable } from 'kysely';
import type { AnyMessageType, Message, Sender, ThreadsScope, ThreadsTables } from '../types.ts';
import { typeKey } from './type-key.ts';

type MessageRow = Selectable<ThreadsTables['threads_messages']>;

// The messages of the rows, in their order, with what each says, or null once that was erased.
export async function readOpenedMessages(
  tx: ReadTx<ThreadsScope>,
  rows: readonly MessageRow[],
  types: ReadonlyMap<string, AnyMessageType>,
): Promise<readonly Message[]> {
  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  return rows.map((row) => toMessage(row, payloads.get(row.event_id), types));
}

function toMessage(
  row: MessageRow,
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

function toSender(row: MessageRow): Sender {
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
