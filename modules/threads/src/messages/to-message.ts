import type { Selectable } from 'kysely';
import type { AnyMessageType, Message, Sender, ThreadsTables } from '../types.ts';
import type { MessagePayload } from './parse-message-payload.ts';
import { typeKey } from './type-key.ts';

export type MessageRow = Selectable<ThreadsTables['threads_messages']>;

// A message from its row and what it says, with a null value once that was erased.
export function toMessage(
  row: MessageRow,
  said: MessagePayload | null,
  types: ReadonlyMap<string, AnyMessageType>,
): Message {
  const dueAtMs = said?.dueAtMs ?? null;

  return {
    id: row.message_id,
    seq: row.seq,
    type: row.type,
    value: said?.value ?? null,
    atMs: row.at_ms,
    wakesAtMs: row.wakes === 1 ? Math.max(row.wakes_at_ms, row.at_ms) : null,
    ...(row.wake_limit_reached === 1 ? { wakeLimitReached: true } : {}),
    ...(dueAtMs === null ? {} : { dueAtMs }),
    from: toSender(row),
    ...(said?.reference === undefined ? {} : { reference: said.reference }),
    ...(said?.isCutShort === true ? { isCutShort: true } : {}),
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

  if (row.from_kind === 'heard') {
    return { kind: 'heard', feature: row.from_id };
  }

  return row.from_kind === 'thread'
    ? { kind: 'thread', threadID: row.from_id }
    : { kind: 'feature', name: row.from_id };
}
