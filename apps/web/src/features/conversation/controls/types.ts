// The controls in the row above the messages. Interrupt stands beside Send.
export type ConversationControl = 'pause' | 'resume' | 'stop';

// How a thread stands under the holds of nixie. paused-by-nixie is a pause of all of nixie that the
// thread was not let through.
export type HoldState = 'none' | 'paused' | 'paused-by-nixie';
