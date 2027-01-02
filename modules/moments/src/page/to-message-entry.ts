import { field } from '@heynixie/kernel';
import type { RecordedMessage } from '@heynixie/threads';
import { z } from 'zod';
import { pickPlainText } from '../stretch/pick-plain-text.ts';
import type { MessageEntry } from './entry-output.ts';

const pastedSpan = z.object({
  start: z.int(),
  end: z.int(),
  source: z.enum(['pasted', 'dropped']),
});

const pastedSpans = z.array(pastedSpan);

const attached = z.object({
  fileIDs: z.array(z.string()).optional(),
  pasted: pastedSpans.optional(),
});

const subject = field.subject();
const messageID = field.id('threads.message');
const threadID = field.id('threads.thread');

export interface MessageReading {
  // The thread that reads, or null for the user.
  readonly readerID: string | null;

  // What the user's page shows of a message that isn't plain words, or null when nothing is left.
  readonly words: string | null;
}

// A message as the moment shows it, whole. One that is forgotten or can't be opened keeps its place
// with no text. Only plain words count as the user's or the reader's own.
export function toMessageEntry(message: RecordedMessage, reading: MessageReading): MessageEntry {
  const isPresent = message.state === 'present';
  const plain = isPresent ? pickPlainText(message) : null;
  const parts = isPresent ? attached.safeParse(message.value).data : undefined;
  const pasted = plain === null ? [] : (parts?.pasted ?? []);
  const fileIDs = parts?.fileIDs ?? [];
  const from = message.from;

  const shared = {
    messageID: messageID.parse(message.id),
    ...(message.reference === undefined ? {} : { reference: subject.parse(message.reference) }),
    atMs: message.atMs,
    text: isPresent ? (plain ?? reading.words) : null,
    ...(pasted.length === 0 ? {} : { pasted }),
    ...(fileIDs.length === 0 ? {} : { fileIDs }),
    isCut: false,
  };

  const isWorded = isPresent && plain === null;

  if (!isWorded && (from.kind === 'user' || from.kind === 'heard')) {
    return { ...shared, who: 'user' };
  }

  if (!isWorded && from.kind === 'thread' && from.threadID === message.threadID) {
    return reading.readerID === message.threadID
      ? { ...shared, who: 'assistant' }
      : { ...shared, who: 'assistant', sentBy: { thread: threadID.parse(message.threadID) } };
  }

  return {
    ...shared,
    who: 'others',
    sentBy:
      from.kind === 'thread'
        ? { thread: threadID.parse(from.threadID) }
        : { feature: message.sender },
  };
}
