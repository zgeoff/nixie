import type { Conversation, ConversationMessage, ReadInput } from '@heynixie/conversation';
import { MESSAGE_SUBJECT_TYPE } from '@heynixie/conversation';
import type { CallResult } from '@heynixie/core';
import type { Thread, ThreadMessage } from '@heynixie/model-loop';

export type ReadMessages = (
  input: ReadInput,
) => Promise<CallResult<readonly ConversationMessage[]>>;

export const CONVERSATION_THREAD_ID = 'conversation';

// The conversation as the loop's thread. Reads go through the assistant's granted client, and
// replies arrive as the assistant sender, in the loop's transaction. The assistant's actor is read
// at each read, because the host learns it only once it has started.
export function buildConversationThread(
  inbox: Conversation,
  readMessages: ReadMessages,
  readAssistantID: () => string | null,
): Thread {
  return {
    threadID: CONVERSATION_THREAD_ID,
    receiptType: MESSAGE_SUBJECT_TYPE,
    deliver: inbox.receiveFrom('assistant'),
    read: async (afterMessageID, limit) => {
      const input = afterMessageID === null ? { limit } : { afterMessageID, limit };

      const result = await readMessages(input);

      if (result.kind !== 'done') {
        return { kind: 'unavailable', reason: result.kind };
      }

      const assistantID = readAssistantID();

      return {
        kind: 'messages',
        messages: result.value.map((message) => toThreadMessage(message, assistantID)),
      };
    },
  };
}

function toThreadMessage(message: ConversationMessage, assistantID: string | null): ThreadMessage {
  const author = message.author;
  const text = message.state === 'present' ? message.text : null;
  const source = { type: MESSAGE_SUBJECT_TYPE, id: message.messageID };
  const base = { messageID: message.messageID, atMs: message.atMs, text, source };

  if (author.kind === 'sender') {
    return author.sender === 'assistant'
      ? { ...base, from: 'assistant' }
      : { ...base, from: 'sender', sender: author.sender };
  }

  return { ...base, from: author.actorID === assistantID ? 'assistant' : 'owner' };
}
