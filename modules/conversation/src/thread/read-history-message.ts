import type { ReadTx } from '@heynixie/kernel';
import type { RecordedMessage } from '@heynixie/threads';
import { readShownMessage } from '../chat/operations/read-shown-message.ts';
import type { ConversationMessage } from '../chat/schema/message-schema.ts';
import type { ChatScope } from '../chat/types.ts';
import { ASSISTANT_SENDER, CONVERSATION_THREAD_ID } from '../constants.ts';
import { readInboxRow } from './state/read-inbox-row.ts';
import type { ThreadParts } from './types.ts';

// One message as a thread's history shows it. An author names a thread by its public ID and never an
// inbox, and only for a message from another thread than the one read.
export async function readHistoryMessage(
  tx: ReadTx<ChatScope>,
  parts: Pick<ThreadParts, 'options'>,
  message: RecordedMessage,
  threadID: string,
): Promise<ConversationMessage> {
  const shown = await readShownMessage(tx.wired, message, parts.options);

  const author = shown.author;

  if (author.kind === 'actor') {
    return shown;
  }

  const isOwn = message.from.kind === 'thread' && message.from.threadID === message.threadID;
  const written = isOwn ? message.threadID : (author.threadID ?? null);
  const from = written === null ? null : await readPublicID(tx, written);
  const elsewhere = from === null || from === threadID ? {} : { threadID: from };

  return {
    ...shown,
    author: {
      kind: 'sender',
      sender: isOwn ? ASSISTANT_SENDER : author.sender,
      ...elsewhere,
      ...(author.isAbout === true ? { isAbout: true } : {}),
    },
  };
}

async function readPublicID(tx: ReadTx<ChatScope>, threadID: string): Promise<string> {
  if (threadID === CONVERSATION_THREAD_ID) {
    return threadID;
  }

  const row = await readInboxRow(tx, threadID);

  return row?.thread_id ?? threadID;
}
