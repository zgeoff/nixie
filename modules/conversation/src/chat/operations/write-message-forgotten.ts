import { toSentenceStart } from '@heynixie/agent';
import { done, refuse } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { readKeptMessage } from '../../ordinary/read-kept-message.ts';
import { CHAT_MESSAGE_TYPES } from '../chat-message-types.ts';
import type { Forgotten } from '../schema/forget-input.ts';
import type { ChatScope, CreateConversationOptions } from '../types.ts';
import type { AskedTx, ChatThread } from './types.ts';

// Erases a message, and tells the agent that kept it that the user did. The line would name the user for
// a forget that an agent asked for.
export async function writeMessageForgotten(
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'ownerName'>,
  tx: WriteTx<ChatScope> & AskedTx,
  messageID: string,
) {
  const kept = await readKeptMessage(tx, messageID, chat.readRecord);

  if (kept === null) {
    return refuse({ kind: 'not-found' } as const);
  }

  const forgotten = await chat.forgetMessage(tx.wired, kept.threadID, messageID);

  if (forgotten.kind !== 'forgotten') {
    return refuse(forgotten);
  }

  if (findAskingThread(tx.action.cause) === null) {
    await chat.deliver(tx.wired, kept.threadID, 'forgotten', {
      key: `forgotten/${messageID}`,
      value: CHAT_MESSAGE_TYPES.forgotten.value.parse({
        messageID,
        ownerName: toSentenceStart(options.ownerName),
      }),

      wake: false,
    });
  }

  return done<Forgotten>({
    kind: 'forgotten',
  });
}
