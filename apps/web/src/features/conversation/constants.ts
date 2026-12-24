// The conversation's thread. What happens on every other thread, such as a task's, stays off this view.
export const conversationThreadID = 'conversation';
export const MESSAGE_SUBJECT_TYPE = 'threads.message';

// The envelopes that add a message to a thread, after which the view of that thread reads the messages
// it has not shown.
export const messageEventKinds: readonly string[] = ['threads.delivered', 'threads.said'];

// The envelope that erases an event's words, after which the view reads which messages are forgotten.
export const erasedEventKind = 'events.erased';
