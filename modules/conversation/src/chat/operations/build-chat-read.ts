import { done } from '@heynixie/kernel';
import type { WiredRead } from '@heynixie/kernel';
import type { RecordQuery, RecordedMessage } from '@heynixie/threads';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { ASSISTANT_SENDER } from '../../constants.ts';
import { CHAT_MESSAGE_TYPES } from '../chat-message-types.ts';
import { messageSchema } from '../schema/message-schema.ts';
import type { ConversationMessage, MessageAuthor } from '../schema/message-schema.ts';
import { findReadIssue, readInput } from '../schema/read-input.ts';
import type { ReadInput } from '../schema/read-input.ts';
import type { ChatKit, CreateConversationOptions } from '../types.ts';
import { parsePostedFiles } from './parse-posted-files.ts';
import { pickMessageText } from './pick-message-text.ts';
import { readMessageWords } from './read-message-words.ts';
import type { ChatThread } from './types.ts';

export function buildChatRead(
  kit: ChatKit,
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'wordForUser'>,
) {
  return kit.operation({
    description:
      'Reads the conversation a page at a time, oldest first. Pass newest for the last page, then the first message ID of a page as beforeMessageID for the page before it.',
    input: readInput,
    output: z.array(messageSchema),
    check: findReadIssue,
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Read the conversation', fields: [] }),
    apply: async (tx, input) => {
      const page = await chat.readMessages(tx.wired, toRecordQuery(input));
      const shown = await Promise.all(page.map((message) => readShown(tx.wired, message, options)));

      return done(shown);
    },
  });
}

const DEFAULT_LIMIT = 100;

function toRecordQuery(input: ReadInput): RecordQuery {
  return {
    ...(input.afterMessageID === undefined ? {} : { after: input.afterMessageID }),
    ...(input.beforeMessageID === undefined ? {} : { before: input.beforeMessageID }),
    ...(input.newest === undefined ? {} : { isNewest: input.newest }),
    ...(input.messageID === undefined ? {} : { messageID: input.messageID }),
    ...(input.forgotten === undefined ? {} : { isForgotten: input.forgotten }),
    limit: input.limit ?? DEFAULT_LIMIT,
  };
}

async function readShown(
  wired: WiredRead,
  message: RecordedMessage,
  options: Pick<CreateConversationOptions, 'wordForUser'>,
): Promise<ConversationMessage> {
  const author = pickAuthor(message);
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

function pickAuthor(message: RecordedMessage): MessageAuthor {
  const from = message.from;

  if (from.kind === 'user' || from.kind === 'actor') {
    return { kind: 'actor', actorID: from.actorID };
  }

  if (from.kind === 'thread' && from.threadID === message.threadID) {
    return { kind: 'sender', sender: ASSISTANT_SENDER };
  }

  const threadID = from.kind === 'thread' ? from.threadID : message.about;

  return {
    kind: 'sender',
    sender: message.sender,
    ...(threadID === undefined ? {} : { threadID }),
  };
}
