import { findMessageType, text } from '@heynixie/threads';
import type { Message } from '@heynixie/threads';
import { isRecord } from '@zgeoff/std';

// A message's own words, or null for one that its type puts into a sentence. A type that holds a text
// and no sentence is words too, such as the notice that a turn failed.
export function pickPlainText(message: Message): string | null {
  const type = findMessageType(message);

  const hasWords =
    text.is(message) ||
    type?.hasWords === true ||
    (type !== null && type.formatWords === undefined && type.formatUserWords === undefined);

  const value: unknown = message.value;

  return hasWords && isRecord(value) && typeof value['text'] === 'string' ? value['text'] : null;
}
