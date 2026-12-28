import type { WiredRead } from '@heynixie/kernel';
import type { RecordedMessage } from '@heynixie/threads';
import { match } from 'ts-pattern';
import { CHAT_MESSAGE_TYPES } from '../chat-message-types.ts';
import type { ConversationMessage } from '../schema/message-schema.ts';
import type { CreateConversationOptions } from '../types.ts';
import { parsePostedFiles } from './parse-posted-files.ts';
import { pickMessageAuthor } from './pick-message-author.ts';
import { pickMessageText } from './pick-message-text.ts';
import { readMessageWords } from './read-message-words.ts';

// One message of a record, as a reader's page shows it.
export async function readShownMessage(
  wired: WiredRead,
  message: RecordedMessage,
  options: Pick<CreateConversationOptions, 'wordForUser'>,
): Promise<ConversationMessage> {
  const author = pickMessageAuthor(message);
  const head = { messageID: message.id, atMs: message.atMs };

  if (CHAT_MESSAGE_TYPES.startedFresh.is(message)) {
    return { ...head, author, state: 'fresh-start' };
  }

  if (message.state === 'forgotten') {
    return { ...head, author, state: 'forgotten' };
  }

  if (message.state === 'damaged') {
    return { ...head, author, state: 'damaged', detail: 'nixie could not open what it says' };
  }

  const own = pickMessageText(message);

  const words = await readMessageWords(wired, message, options);

  const fileIDs = own === null ? undefined : parsePostedFiles(message.value);
  const files = fileIDs === undefined ? {} : { files: fileIDs };

  return match(author)
    .returnType<ConversationMessage>()
    .with({ kind: 'actor' }, (actor) => ({
      ...head,
      author: actor,
      state: 'present',
      text: words,
      ...files,
    }))
    .with({ kind: 'sender' }, (sender) => ({
      ...head,
      author: sender,
      state: 'present',
      text: words,
      ...files,
    }))
    .exhaustive();
}
