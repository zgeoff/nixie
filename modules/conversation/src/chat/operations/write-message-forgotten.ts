import { toSentenceStart } from '@heynixie/agent';
import { done, refuse } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { BLIND_OWNER_NAME } from '../../thread/constants.ts';
import { readInboxRow } from '../../thread/state/read-inbox-row.ts';
import { CHAT_MESSAGE_TYPES } from '../chat-message-types.ts';
import type { Forgotten } from '../schema/forget-input.ts';
import type { ChatScope, CreateConversationOptions } from '../types.ts';
import type { AskedTx, ChatThread } from './types.ts';

// Erases a message, and tells the assistant that the user did. The assistant reads the result of a
// forget of its own, and the line would name the user for it.
export async function writeMessageForgotten(
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'ownerName'>,
  tx: WriteTx<ChatScope> & AskedTx,
  messageID: string,
) {
  const forgotten = await chat.forgetMessage(tx.wired, messageID);

  if (forgotten.kind !== 'forgotten') {
    return refuse(forgotten);
  }

  if (findAskingThread(tx.action.cause) !== chat.threadID) {
    const inbox = await readInboxRow(tx, chat.threadID);

    const ownerName = inbox?.is_blind === 1 ? BLIND_OWNER_NAME : options.ownerName;

    await chat.deliver(tx.wired, chat.threadID, 'forgotten', {
      key: `forgotten/${messageID}`,
      value: CHAT_MESSAGE_TYPES.forgotten.value.parse({
        messageID,
        ownerName: toSentenceStart(ownerName),
      }),

      wake: false,
    });
  }

  return done<Forgotten>({
    kind: 'forgotten',
  });
}
