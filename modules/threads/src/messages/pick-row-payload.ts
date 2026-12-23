import { UnreadableEventError } from '@heynixie/kernel';
import type { PayloadOpened } from '@heynixie/kernel';
import { THREAD_KINDS } from '../constants.ts';
import { parseMessagePayload } from './parse-message-payload.ts';
import type { MessagePayload } from './parse-message-payload.ts';
import type { MessageRow } from './to-message.ts';

// What the message of a row says, or null once that was erased, when it is damaged, or when it
// doesn't fit its kind. One message that can't be read never holds up the others.
export function pickRowPayload(
  row: Pick<MessageRow, 'from_kind' | 'type'>,
  opened: PayloadOpened | undefined,
): MessagePayload | null {
  if (opened?.kind !== 'present') {
    return null;
  }

  const kind = pickMessageKind(row.from_kind);

  try {
    return parseMessagePayload({ kind, type: row.type }, opened.payload);
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return null;
    }

    throw error;
  }
}

function pickMessageKind(from: MessageRow['from_kind']) {
  if (from === 'self') {
    return THREAD_KINDS.said;
  }

  return from === 'heard' ? THREAD_KINDS.heard : THREAD_KINDS.delivered;
}
