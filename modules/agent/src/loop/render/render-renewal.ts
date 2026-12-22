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

// Why the transcript reopened, and the line that leads its recent messages when any render.
const RENEWAL_LEADS = {
  forget: {
    reason:
      'nixie cleared your transcript after something was forgotten, so your earlier tool calls and their results are gone. Check again before you rely on one.',
    messages: 'These are the recent messages of this thread, oldest first:',
  },
  expiry: {
    reason:
      'nixie cleared your transcript after something in it expired, so your earlier tool calls and their results are gone. Check again before you rely on one.',
    messages: 'These are the recent messages of this thread, oldest first:',
  },
  import: {
    reason: 'nixie moved to a new version and kept this thread.',
    messages: 'These are its recent messages, oldest first:',
  },
  overflow: {
    reason:
      "Your context was rebuilt because the last request overflowed the model's window, so it holds no tool result of this turn. Earlier history is in the event log.",
    messages: 'These are the recent messages of this thread, oldest first:',
  },
} as const;

// The renewal's body: why the transcript reopened, then each message it holds, framed as the live
// transcript frames it, so a delivered message's text can't pass for the owner's words.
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

  const lead = RENEWAL_LEADS[record.reason];

  return lines.length === 0
    ? lead.reason
    : [`${lead.reason} ${lead.messages}`, ...lines].join('\n\n');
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
