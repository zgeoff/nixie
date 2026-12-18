import { readMessageType } from '@heynixie/threads';
import type { RecordedMessage } from '@heynixie/threads';
import { isRecord } from '@zgeoff/std';
import { ASSISTANT_SENDER } from '../constants.ts';
import { messageFileSchema } from './message-schema.ts';
import type { ConversationMessage, MessageAuthor } from './message-schema.ts';

// A message of the thread's record as the user's view shows it. A feature's own message reads in the
// words its type gives it.
export function toConversationMessage(message: RecordedMessage): ConversationMessage {
  const author = toAuthor(message);
  const head = { messageID: message.id, atMs: message.atMs, author };

  if (message.state === 'forgotten') {
    return { ...head, state: 'forgotten' };
  }

  const words = message.state === 'damaged' ? null : pickWords(message);

  if (words === null) {
    return { ...head, state: 'damaged', detail: `message ${message.id} would not open` };
  }

  const file = isRecord(message.value) ? messageFileSchema.safeParse(message.value['file']) : null;

  const body = {
    messageID: message.id,
    atMs: message.atMs,
    state: 'present' as const,
    text: words,
    ...(file?.success === true ? { file: file.data } : {}),
  };

  return author.kind === 'actor' ? { ...body, author } : { ...body, author };
}

function toAuthor(message: RecordedMessage): MessageAuthor {
  const from = message.from;

  if (from.kind === 'user' || from.kind === 'actor') {
    return { kind: 'actor', actorID: from.actorID };
  }

  // Another thread is named by the feature that delivered for it.
  const isOwn = from.kind === 'thread' && from.threadID === message.threadID;

  return { kind: 'sender', sender: isOwn ? ASSISTANT_SENDER : message.sender };
}

function pickWords(message: RecordedMessage): string | null {
  const value = message.value;
  const words = readMessageType(message)?.words?.(value);

  if (words !== undefined) {
    return words;
  }

  return isRecord(value) && typeof value['text'] === 'string' ? value['text'] : null;
}
