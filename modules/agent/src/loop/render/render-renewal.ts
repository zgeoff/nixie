import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord, ZonedRecord } from '../state/types.ts';
import { formatMessageTime } from '../time/format-message-time.ts';
import { formatMessageWhen } from '../time/format-message-when.ts';
import type { LoopPayload } from '../turn/loop-payload-schemas.ts';
import { pickDeviceFacts } from '../turn/pick-device-facts.ts';
import { pickWords } from '../turn/pick-words.ts';
import type { Opened } from '../turn/types.ts';
import { collectFileMarkers } from './collect-file-markers.ts';
import { frameOwnerMessage } from './frame-owner-message.ts';
import { frameSystemMessage } from './frame-system-message.ts';
import type { InputFrame } from './render-input.ts';
import { renderMessageBody } from './render-message-body.ts';
import { toBlockID } from './to-block-id.ts';

const MESSAGES_LEAD = 'These are the recent messages of this thread, oldest first:';

// The renewal's body: each message it holds, framed as the live transcript frames it, so a delivered
// message's text can't pass for the owner's words. null when it holds none. The status lines say why the
// transcript reopened.
export function renderRenewal(
  record: LoopRecord,
  opened: Opened | undefined,
  frame: InputFrame,
): string | null {
  if (record.kind !== 'renewed') {
    return null;
  }

  const messages = pickWords(LOOP_KINDS.renewed, opened)?.messages ?? [];
  const lines = messages.map((message) => renderHistoryLine(message, frame, record));

  return lines.length === 0 ? null : [MESSAGES_LEAD, ...lines].join('\n\n');
}

type HistoryMessage = LoopPayload<typeof LOOP_KINDS.renewed>['messages'][number];

function renderHistoryLine(
  message: HistoryMessage,
  frame: InputFrame,
  record: ZonedRecord,
): string {
  const text = message.text;
  const atMs = message.atMs;
  const zone = record.zone;
  const sent = formatMessageTime(atMs, zone, record.atMs);
  const blockID = message.blockID ?? toBlockID(record.eventID);

  // An older message shows its pictures as markers alone, which name the file for a closer look.
  const body = renderMessageBody({
    text,
    pasted: message.pasted ?? [],
    blockID,
    markers: collectFileMarkers({
      eventID: record.eventID,
      blockID,
      kept: message,
      request: frame.files,
    }),
  });

  if (message.from === 'owner') {
    const device = pickDeviceFacts(message);

    return frameOwnerMessage({
      ...(message.shortID === undefined ? {} : { id: message.shortID }),
      from: frame.ownerName,
      sent: formatMessageWhen({ ...device, atMs }, zone, record.atMs),
      ...(device.session === undefined ? {} : { session: device.session }),
      isSpoken: message.isSpoken === true,
      text: body,
    });
  }

  if (message.from === 'assistant') {
    const cut = message.isCutShort === true ? ', cut short' : '';

    return `[You, ${sent}${cut}]\n${text}`;
  }

  return frameSystemMessage({
    type: message.messageType ?? 'message',
    blockID,
    at: sent,
    body,
  });
}
