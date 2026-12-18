export {
  ASSISTANT_SENDER,
  CONTEXT_IMPORTED_KIND,
  CONTEXT_ROLE,
  CONTEXT_SUBJECT_TYPE,
  CONVERSATION_THREAD_ID,
  COPIED_FROM_ROLE,
  EVENT_TARGET_TYPE,
} from './constants.ts';

export { conversation } from './conversation.ts';
export type { ConversationMessage, MessageAuthor } from './messages/message-schema.ts';
export type { Forgotten } from './operations/build-forget-message.ts';
export type { ReadInput } from './operations/build-read-messages.ts';

export type {
  Conversation,
  ConversationOperations,
  ConversationOptions,
  ConversationScope,
} from './types.ts';
