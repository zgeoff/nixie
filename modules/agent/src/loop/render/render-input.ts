import type { ModelPicture } from '../../types.ts';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import { formatMessageTime } from '../time/format-message-time.ts';
import { formatMessageWhen } from '../time/format-message-when.ts';
import { parseOpened } from '../turn/parse-opened.ts';
import { pickDeviceFacts } from '../turn/pick-device-facts.ts';
import type { Opened } from '../turn/types.ts';
import { collectFileMarkers } from './collect-file-markers.ts';
import type { FileMarker } from './collect-file-markers.ts';
import { collectShownPictures } from './collect-shown-pictures.ts';
import { frameOwnerMessage } from './frame-owner-message.ts';
import { frameSystemMessage } from './frame-system-message.ts';
import { renderMessageBody } from './render-message-body.ts';
import { toBlockID } from './to-block-id.ts';
import type { RequestFiles } from './types.ts';

export interface InputFrame {
  readonly ownerName: string;

  // Left out for a transcript that names no file.
  readonly files?: RequestFiles;
}

type InputRecord = Extract<LoopRecord, { kind: 'input' }>;

// One message as the model reads it: the owner's in an owner element, a delivered one in a system
// element of its producer's type under a block ID, each with its time in the zone it was kept in, and
// a wake's text, nixie's own words, as it is.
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

  const zone = record.zone;

  const body = renderMessageBody({
    text,
    pasted: said.payload.pasted ?? [],
    blockID: toBlockID(record.eventID),
    markers: collectInputMarkers(record, frame),
  });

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
      isSpoken: said.payload.isSpoken === true,
      gaps,
      text: body,
    });
  }

  return frameSystemMessage({
    type: record.messageType ?? 'message',
    blockID: toBlockID(record.eventID),
    at: formatMessageTime(record.sentAtMs, zone, record.atMs),
    gaps,
    body,
  });
}

// The pictures of a message that the request carries, each with its marker in the message's text.
export function collectInputPictures(
  record: InputRecord,
  frame: InputFrame,
): readonly ModelPicture[] {
  return record.wake || record.erased
    ? []
    : collectShownPictures(collectInputMarkers(record, frame), frame.files);
}

function collectInputMarkers(
  record: Extract<InputRecord, { wake: false }>,
  frame: InputFrame,
): readonly FileMarker[] {
  return collectFileMarkers({
    eventID: record.eventID,
    blockID: toBlockID(record.eventID),
    kept: record,
    request: frame.files,
  });
}
