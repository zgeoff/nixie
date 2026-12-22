import type { PayloadOpened } from '@heynixie/kernel';
import type { Selectable } from 'kysely';
import type { AnyMessageType, Message, Sender, ThreadsTables } from '../types.ts';
import { typeKey } from './type-key.ts';

export type MessageRow = Selectable<ThreadsTables['threads_messages']>;

// A message from its row and its opened payload, with a null value once what it says was erased.
export function toMessage(
  row: MessageRow,
  payload: PayloadOpened | undefined,
  types: ReadonlyMap<string, AnyMessageType>,
): Message {
  const dueAtMs = payload?.kind === 'present' ? payload.payload['dueAtMs'] : undefined;

  return {
    id: row.message_id,
    type: row.type,
    value: payload?.kind === 'present' ? (payload.payload['value'] ?? null) : null,
    atMs: row.at_ms,
    wakesAtMs: row.wakes === 1 ? Math.max(row.wakes_at_ms, row.at_ms) : null,
    ...(typeof dueAtMs === 'number' ? { dueAtMs } : {}),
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
