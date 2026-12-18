import type { LoopRecord } from '../state/types.ts';
import { formatMessageTime } from '../time/format-message-time.ts';
import type { Opened } from '../turn/types.ts';
import { frameOwnerMessage } from './frame-owner-message.ts';
import { frameSystemMessage } from './frame-system-message.ts';
import { renderTypedText } from './render-typed-text.ts';
import { toBlockID } from './to-block-id.ts';

export interface InputFrame {
  readonly zone: string;
  readonly ownerName: string;
}

type InputRecord = Extract<LoopRecord, { kind: 'input' }>;

// One message as the model reads it: the owner's in v1's owner element, a delivered one in a
// system element of its producer's type under a block ID, each with its time in the owner's zone,
// and a wake's text, nixie's own words, as it is.
export function renderInput(
  record: InputRecord,
  opened: Opened | undefined,
  frame: InputFrame,
): string {
  if (opened?.kind !== 'present') {
    return opened?.kind === 'damaged'
      ? '(This message could not be opened.)'
      : '(This message was forgotten.)';
  }

  const text = opened.payload['text'];

  if (typeof text !== 'string') {
    return '(This message could not be opened.)';
  }

  if (record.wake) {
    return text;
  }

  const session = opened.payload['sessionLabel'];
  const sent = formatMessageTime(record.sentAtMs, frame.zone, record.atMs, opened.payload['zone']);

  if (opened.payload['from'] === 'owner') {
    return frameOwnerMessage({
      ...(record.shortID === undefined ? {} : { id: record.shortID }),
      from: frame.ownerName,
      sent,
      ...(typeof session === 'string' ? { session } : {}),
      text: renderTypedText(text, opened.payload['pasted'], toBlockID(record.eventID)),
    });
  }

  return frameSystemMessage({
    type: record.messageType ?? 'message',
    blockID: toBlockID(record.eventID),
    at: sent,
    body: text,
  });
}
