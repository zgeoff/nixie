import { isRecord } from '@zgeoff/std';
import type { LoopRecord } from '../state/types.ts';
import { formatMessageTime } from '../time/format-message-time.ts';
import type { Opened } from '../turn/types.ts';
import { frameOwnerMessage } from './frame-owner-message.ts';
import { frameSystemMessage } from './frame-system-message.ts';
import type { InputFrame } from './render-input.ts';
import { renderTypedText } from './render-typed-text.ts';
import { toBlockID } from './to-block-id.ts';

// Why the transcript reopened, and the line that leads its recent messages when any render.
const RENEWAL_LEADS = {
  forget: {
    reason:
      'nixie cleared your transcript after something was forgotten, so your earlier tool calls and their results are gone. Check again before you rely on one.',
    messages: 'These are the recent messages of this thread, oldest first:',
  },
  import: {
    reason: 'nixie moved to a new version and kept this thread.',
    messages: 'These are its recent messages, oldest first:',
  },

  // v1 told the model nothing of this one.
  age: {
    reason: null,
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

  if (lines.length === 0) {
    return lead.reason;
  }

  const opening = lead.reason === null ? lead.messages : `${lead.reason} ${lead.messages}`;

  return [opening, ...lines].join('\n\n');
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

  const sent = formatMessageTime(atMs, frame.zone, record.atMs, message['zone']);
  const shortID = message['shortID'];
  const session = message['sessionLabel'];
  const messageType = message['messageType'];
  const blockID = message['blockID'];
  const markers = pickMarkers(message['markers']);

  if (message['from'] === 'owner') {
    return frameOwnerMessage({
      ...(typeof shortID === 'string' ? { id: shortID } : {}),
      from: frame.ownerName,
      sent,
      ...(typeof session === 'string' ? { session } : {}),
      text: [renderTypedText(text, message['pasted'], String(message['spanID'])), ...markers].join(
        '\n',
      ),
    });
  }

  if (message['from'] === 'assistant') {
    return `[You, ${sent}]\n${text}`;
  }

  return frameSystemMessage({
    type: typeof messageType === 'string' ? messageType : 'message',
    blockID: typeof blockID === 'string' ? blockID : toBlockID(record.eventID),
    at: sent,
    body: [text, ...markers].join('\n'),
  });
}

// What stands for each file the message brought. A renewal shows the model no picture, as v1's did.
function pickMarkers(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((marker) => typeof marker === 'string') : [];
}
