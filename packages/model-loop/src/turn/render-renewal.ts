import { isRecord } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { LoopRecord } from '../state/types.ts';
import type { Opened } from './types.ts';

const RENEWAL_LEADS = {
  forget:
    'nixie cleared your transcript after something was forgotten, so your earlier tool calls and their results are gone. Check again before you rely on one. These are the recent messages of this thread, oldest first:',
  import:
    'nixie moved to a new version and kept this thread. These are its recent messages, oldest first:',
} as const;

const UNTRACED_NOTICE =
  'Your summary of earlier messages is gone too, because it held a tool call nixie could not link to what it made.';

// The renewal as one message: why the transcript reopened, then each message it holds.
export function renderRenewal(record: LoopRecord, opened: Opened | undefined): string | null {
  if (record.kind !== 'renewed' || opened?.kind !== 'present') {
    return null;
  }

  const messages = opened.payload['messages'];

  const lines = Array.isArray(messages)
    ? messages.flatMap((message: unknown) => {
        const line = isRecord(message) ? renderHistoryLine(message) : null;

        return line === null ? [] : [line];
      })
    : [];

  const dropped = record.untracedSummaries > 0 ? [UNTRACED_NOTICE] : [];

  return [RENEWAL_LEADS[record.reason], ...dropped, ...lines].join('\n\n');
}

// Each message with who it came from. A delivered message names its sender, so the model never
// takes outside text for the owner's words.
function renderHistoryLine(message: Readonly<Record<string, unknown>>): string | null {
  const text = message['text'];
  const atMs = message['atMs'];
  const sender = message['sender'];

  if (typeof text !== 'string' || typeof atMs !== 'number') {
    return null;
  }

  const at = new Date(atMs).toISOString();

  const from = match(message['from'])
    .with('owner', () => 'The owner')
    .with('assistant', () => 'You')
    .otherwise(() => `Delivered by ${typeof sender === 'string' ? sender : 'a sender'}`);

  return `[${from}, ${at}]\n${text}`;
}
