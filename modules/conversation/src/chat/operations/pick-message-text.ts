import { findMessageType, text } from '@heynixie/threads';
import type { Message } from '@heynixie/threads';
import { isRecord } from '@zgeoff/std';
import { CHAT_MESSAGE_TYPES } from '../chat-message-types.ts';

// The message's own words, or null for one that holds facts in place of words.
export function pickMessageText(message: Message): string | null {
  const hasWords =
    text.is(message) ||
    CHAT_MESSAGE_TYPES.failed.is(message) ||
    findMessageType(message)?.hasWords === true;

  const value: unknown = message.value;

  return hasWords && isRecord(value) && typeof value['text'] === 'string' ? value['text'] : null;
}
