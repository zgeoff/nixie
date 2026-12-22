import { findMessageType, text } from '@heynixie/threads';
import type { Message } from '@heynixie/threads';
import { isRecord } from '@zgeoff/std';
import { renderFileLines } from './render-file-lines.ts';
import { resolveShownValue } from './resolve-shown-value.ts';
import type { MessageWordingOptions, MessageWords } from './types.ts';

// A message as its type words it, with a line for each file it holds.
export async function resolveTypedWords(
  options: MessageWordingOptions,
  message: Message,
  threadID: string,
): Promise<MessageWords> {
  const type = findMessageType(message);

  if (type === null || message.value === null) {
    return { text: 'This came from a feature that nixie no longer has.', messageType: 'message' };
  }

  const shown = await resolveShownValue(type.value, message.value, {
    ...options.surface,
    threadID,
  });

  const words = type.hasWords === true || text.is(message) ? pickText(shown.value) : null;

  const said =
    type.formatWords === undefined
      ? (words ?? JSON.stringify(shown.value))
      : type.formatWords(shown.value);

  return {
    text: [said, ...renderFileLines(shown.files)].join('\n'),
    messageType: type.pickShownAs(message.value),
  };
}

function pickText(value: unknown): string | null {
  return isRecord(value) && typeof value['text'] === 'string' ? value['text'] : null;
}
