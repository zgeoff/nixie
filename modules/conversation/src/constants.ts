export const MESSAGE_SUBJECT_TYPE = 'conversation.message';

// The first letter of each message's short ID, which an import gives the messages it writes.
export const MESSAGE_SHORT_ID_PREFIX = 'msg';
export const POSTED_KIND = 'conversation.posted';
export const RECEIVED_KIND = 'conversation.received';

// The one thread the conversation is, as the loop and the outbox name it.
export const CONVERSATION_THREAD_ID = 'conversation';

// The feature that opens the thread and sends the user's messages to it, and what the thread is named.
export const CONVERSATION_FEATURE = 'conversation';
export const CONVERSATION_THREAD_NAME = 'Conversation';

// The message type of what the user wrote.
export const POSTED_MESSAGE_TYPE = 'conversation.posted';

// The sender name the loop's replies arrive under.
export const ASSISTANT_SENDER = 'assistant';

// Only an import writes this kind. It names the earlier system's session material for one thread,
// such as transcripts and summaries. A forget leaves it alone, as it leaves every summary.
export const CONTEXT_IMPORTED_KIND = 'conversation.context-imported';
export const CONTEXT_SUBJECT_TYPE = 'conversation.context';

export const CONVERSATION_EVENT_KINDS = [
  POSTED_KIND,
  RECEIVED_KIND,
  CONTEXT_IMPORTED_KIND,
] as const;

// The references only an import writes: the history events a message or a context holds a copy of,
// and the context an imported message belongs to.
export const COPIED_FROM_ROLE = 'copied-from';
export const CONTEXT_ROLE = 'context';
export const EVENT_TARGET_TYPE = 'event';
