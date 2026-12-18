// The one thread the conversation is. It is there for good.
export const CONVERSATION_THREAD_ID = 'conversation';

// The name the assistant's own words show under.
export const ASSISTANT_SENDER = 'assistant';

// Only an import writes this kind. It names the earlier system's session material for one thread,
// such as transcripts and summaries. A forget leaves it alone, as it leaves every summary.
export const CONTEXT_IMPORTED_KIND = 'conversation.context-imported';
export const CONTEXT_SUBJECT_TYPE = 'conversation.context';

// The references only an import writes: the history events a message or a context holds a copy of,
// and the context an imported message belongs to.
export const COPIED_FROM_ROLE = 'copied-from';
export const CONTEXT_ROLE = 'context';
export const EVENT_TARGET_TYPE = 'event';
