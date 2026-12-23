import type { MessageRow } from '../messages/to-message.ts';
import type { Text } from '../messages/types.ts';
import { pickShownSpans } from './pick-shown-spans.ts';
import type { RecordEntry, Speaker } from './types.ts';

// The stretch of the message's text an entry shows.
export interface ShownText {
  readonly value: Text | null;
  readonly start: number;
  readonly end: number;
}

// The entry for a message, showing its text from start to end, with null text once it was forgotten.
export function toRecordEntry(row: MessageRow, shown: ShownText): RecordEntry {
  const value = shown.value;
  const who = pickSpeaker(row.from_kind);
  const fileIDs = value?.fileIDs ?? [];
  const spans = value === null ? [] : pickShownSpans(value.pasted ?? [], shown.start, shown.end);

  return {
    messageID: row.message_id,
    who,
    ...(who === 'others' ? { sentBy: pickSender(row) } : {}),
    atMs: row.at_ms,
    text: value === null ? null : value.text.slice(shown.start, shown.end),
    ...(spans.length === 0 ? {} : { pasted: spans }),
    ...(fileIDs.length === 0 ? {} : { fileIDs }),
    isCut: value !== null && shown.end < value.text.length,
  };
}

function pickSpeaker(kind: MessageRow['from_kind']): Speaker {
  if (kind === 'user' || kind === 'heard') {
    return 'user';
  }

  return kind === 'self' ? 'assistant' : 'others';
}

// Another actor's words come through a feature, which the entry names.
function pickSender(row: MessageRow): NonNullable<RecordEntry['sentBy']> {
  return row.from_kind === 'thread' ? { thread: row.from_id } : { feature: row.sender };
}
