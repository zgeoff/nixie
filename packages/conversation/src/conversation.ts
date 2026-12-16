import { forgetMessage } from './forget-message.ts';
import { conversationSchema } from './messages/conversation-schema.ts';
import { messagesProjection } from './messages/messages-projection.ts';
import { postMessage } from './post-message.ts';
import { readLastMessageAtMs } from './read-last-message-at-ms.ts';
import { readMessages } from './read-messages.ts';
import { receiveMessage } from './receive/receive-message.ts';
import type { Conversation } from './types.ts';

export function conversation(): Conversation {
  return {
    name: 'conversation',
    schema: conversationSchema,
    projections: [messagesProjection],
    operations: {
      'conversation.post': postMessage,
      'conversation.read': readMessages,
      'conversation.forget': forgetMessage,
    },
    receiveFrom(sender) {
      if (sender.trim() === '') {
        throw new Error('receiveFrom needs the name of the sender it posts as');
      }

      return (tx, item) => receiveMessage(tx, sender, item);
    },
    readLastMessageAtMs,
  };
}
