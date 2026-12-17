// The model loop's thread for the conversation. Previews of every other thread stay off this view.
export const conversationThreadID = 'conversation';

// The envelopes that add a message, after which the view reads the messages it has not shown.
export const messageEventKinds: readonly string[] = [
  'conversation.posted',
  'conversation.received',
];

// The envelope that erases an event's words, after which the view reads which messages are forgotten.
export const erasedEventKind = 'events.erased';
