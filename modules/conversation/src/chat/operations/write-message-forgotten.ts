import { toSentenceStart } from '@heynixie/agent';
import { done, refuse } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { CHAT_MESSAGE_TYPES } from '../chat-message-types.ts';
import type { Forgotten } from '../schema/forget-input.ts';
import type { ChatScope, CreateConversationOptions } from '../types.ts';
import { isAskedByAssistant } from './is-asked-by-assistant.ts';
import type { AskedTx, ChatThread } from './types.ts';

// Erases a message, and tells the assistant that the user did. The assistant reads the result of a
// forget of its own, and the line would name the user for it.
export async function writeMessageForgotten(
  chat: ChatThread,
  options: Pick<CreateConversationOptions, 'ownerName' | 'tellsForgets'>,
  tx: WriteTx<ChatScope> & AskedTx,
  messageID: string,
) {
  const forgotten = await chat.forgetMessage(tx.wired, messageID);

  if (forgotten.kind !== 'forgotten') {
    return refuse(forgotten);
  }

  if (options.tellsForgets && !isAskedByAssistant(tx)) {
    await chat.deliver(tx.wired, CONVERSATION_THREAD_ID, 'forgotten', {
      key: `forgotten/${messageID}`,
      value: CHAT_MESSAGE_TYPES.forgotten.value.parse({
        messageID,
        ownerName: toSentenceStart(options.ownerName),
      }),
      copies: [],
      wake: false,
    });
  }

  return done<Forgotten>({
    kind: 'forgotten',
    sources: forgotten.copies.map((copy) => ({
      sender: forgotten.sender,
      type: copy.type,
      id: copy.id,
    })),
    ...(forgotten.mayLeaveQuotes === true ? { mayLeaveQuotes: true } : {}),
  });
}
