export const MESSAGE_SUBJECT_TYPE = 'conversation.message';
export const POSTED_KIND = 'conversation.posted';
export const RECEIVED_KIND = 'conversation.received';

// Only an import writes this kind. It names the earlier system's session material for one thread,
// such as transcripts and summaries, which forgetting any imported message of that thread erases.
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
