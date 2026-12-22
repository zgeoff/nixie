import { isRecord } from '@zgeoff/std';
import type { LoopRecord } from '../state/types.ts';
import { formatMessageTime } from '../time/format-message-time.ts';
import { formatMessageWhen } from '../time/format-message-when.ts';
import { parseDeviceFacts } from '../turn/parse-device-facts.ts';
import type { Opened } from '../turn/types.ts';
import { frameOwnerMessage } from './frame-owner-message.ts';
import { frameSystemMessage } from './frame-system-message.ts';
import type { InputFrame } from './render-input.ts';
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
  if (record.kind !== 'renewed' || opened?.kind !== 'present') {
    return null;
  }

  const messages = opened.payload['messages'];

  const lines = Array.isArray(messages)
    ? messages.flatMap((message: unknown) => {
        const line = isRecord(message) ? renderHistoryLine(message, frame, record) : null;

        return line === null ? [] : [line];
      })
    : [];

  return lines.length === 0 ? null : [MESSAGES_LEAD, ...lines].join('\n\n');
}

function renderHistoryLine(
  message: Readonly<Record<string, unknown>>,
  frame: InputFrame,
  record: LoopRecord,
): string | null {
  const text = message['text'];
  const atMs = message['atMs'];

  if (typeof text !== 'string' || typeof atMs !== 'number') {
    return null;
  }

  const sent = formatMessageTime(atMs, frame.timeZone, record.atMs);
  const shortID = message['shortID'];
  const messageType = message['messageType'];
  const blockID = message['blockID'];

  if (message['from'] === 'owner') {
    const device = parseDeviceFacts(message);

    return frameOwnerMessage({
      ...(typeof shortID === 'string' ? { id: shortID } : {}),
      from: frame.ownerName,
      sent: formatMessageWhen({ ...device, atMs }, frame.timeZone, record.atMs),
      ...(device.session === undefined ? {} : { session: device.session }),
      text,
    });
  }

  if (message['from'] === 'assistant') {
    return `[You, ${sent}]\n${text}`;
  }

  return frameSystemMessage({
    type: typeof messageType === 'string' ? messageType : 'message',
    blockID: typeof blockID === 'string' ? blockID : toBlockID(record.eventID),
    at: sent,
    body: text,
  });
}
