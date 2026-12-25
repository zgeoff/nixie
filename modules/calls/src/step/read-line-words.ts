import type { WiredRead } from '@heynixie/kernel';
import { text } from '@heynixie/threads';
import type { Message } from '@heynixie/threads';
import { CALL_MESSAGE_TYPES } from '../messages/call-message-types.ts';
import type { CallParts } from '../types.ts';

export interface Line {
  readonly who: 'caller' | 'you' | 'news';
  readonly text: string;
}

// What a message on the call's thread says and who said it, or null when nothing is left to read or it
// only tells the step what to do.
export async function readLineWords(
  parts: Pick<CallParts, 'options'>,
  wired: WiredRead,
  message: Message,
  threadID: string,
): Promise<Line | null> {
  if (CALL_MESSAGE_TYPES.opening.is(message) || CALL_MESSAGE_TYPES.closing.is(message)) {
    return null;
  }

  const isSpoken = message.from.kind === 'heard' || message.from.kind === 'thread';

  if (isSpoken && text.is(message)) {
    const said = message.value?.text ?? '';

    return said === ''
      ? null
      : { who: message.from.kind === 'heard' ? 'caller' : 'you', text: said };
  }

  const words = await parts.options.wordLateResult(wired, message, threadID);

  return words === null ? null : { who: 'news', text: words };
}
