import type { PayloadOpened } from '@heynixie/kernel';
import { THREAD_KINDS } from '../constants.ts';
import { parseMessagePayload } from './parse-message-payload.ts';
import type { MessagePayload } from './parse-message-payload.ts';
import type { MessageRow } from './to-message.ts';

// What the message of a row says, or null once that was erased or when it is damaged.
export function parseRowPayload(
  row: Pick<MessageRow, 'from_kind' | 'type'>,
  opened: PayloadOpened | undefined,
): MessagePayload | null {
  if (opened?.kind !== 'present') {
    return null;
  }

  const kind = row.from_kind === 'self' ? THREAD_KINDS.said : THREAD_KINDS.delivered;

  return parseMessagePayload({ kind, type: row.type }, opened.payload);
}
