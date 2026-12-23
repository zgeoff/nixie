import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import { formatMessageTime } from '../time/format-message-time.ts';
import { formatMessageWhen } from '../time/format-message-when.ts';
import { parseOpened } from '../turn/parse-opened.ts';
import { pickDeviceFacts } from '../turn/pick-device-facts.ts';
import type { Opened } from '../turn/types.ts';
import { frameOwnerMessage } from './frame-owner-message.ts';
import { frameSystemMessage } from './frame-system-message.ts';
import { toBlockID } from './to-block-id.ts';

export interface InputFrame {
  // The zone of a record that names none of its own.
  readonly homeZone: string;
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
  const said = parseOpened(LOOP_KINDS.input, opened);

  if (said?.kind !== 'present') {
    return said?.kind === 'damaged'
      ? '(This message could not be opened.)'
      : '(This message was forgotten.)';
  }

  const text = said.payload.text;

  if (record.wake) {
    return text;
  }

  const zone = record.zone ?? frame.homeZone;

  const gaps = {
    ...(record.sinceTurnMs === undefined ? {} : { sinceTurnMs: record.sinceTurnMs }),
    ...(record.sinceOwnerMs === undefined ? {} : { sinceOwnerMs: record.sinceOwnerMs }),
  };

  if (said.payload.from === 'owner') {
    const device = pickDeviceFacts(said.payload);
    const when = { ...device, atMs: record.sentAtMs };

    return frameOwnerMessage({
      ...(record.shortID === undefined ? {} : { id: record.shortID }),
      from: frame.ownerName,
      sent: formatMessageWhen(when, zone, record.atMs),
      ...(device.session === undefined ? {} : { session: device.session }),
      gaps,
      text,
    });
  }

  return frameSystemMessage({
    type: record.messageType ?? 'message',
    blockID: toBlockID(record.eventID),
    at: formatMessageTime(record.sentAtMs, zone, record.atMs),
    gaps,
    body: text,
  });
}
