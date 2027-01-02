import type { WiredRead } from '@heynixie/kernel';
import type { RecordedMessage } from '@heynixie/threads';
import type { CreateConversationOptions } from '../types.ts';
import { pickMessageText } from './pick-message-text.ts';

// The words of a message that opened: its own, or the app's for a feature's message.
export async function readMessageWords(
  wired: WiredRead,
  message: RecordedMessage,
  options: Pick<CreateConversationOptions, 'wordForUser'>,
): Promise<string> {
  const own = pickMessageText(message);

  if (own !== null) {
    return own;
  }

  const words = await options.wordForUser(wired, message, message.threadID);

  return words ?? '';
}
