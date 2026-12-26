import { pickField } from '../../../system/utils/pick-field.ts';
import type { Message } from '../types.ts';

// What the assistant had forgotten, from the input of its forget. A message further up than the page
// goes, or a forget whose record can't be read, leaves out whose it was.
export function formatRemoval(
  input: unknown,
  messages: readonly Pick<Message, 'messageID' | 'author'>[],
  youID: string,
): string {
  if (typeof pickField(input, 'actionID') === 'string') {
    return 'Removed a tool call at nixie’s request.';
  }

  const messageID = pickField(input, 'messageID');

  if (typeof messageID !== 'string') {
    return 'Removed something at nixie’s request.';
  }

  const author = messages.find((message) => message.messageID === messageID)?.author;

  return author?.kind === 'actor' && author.actorID === youID
    ? 'Removed a message of yours at nixie’s request.'
    : 'Removed a message at nixie’s request.';
}
