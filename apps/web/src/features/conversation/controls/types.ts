// How the conversation stands under the holds of nixie. paused-by-nixie is a pause of all of nixie
// that the conversation was not let through.
export type HoldState = 'none' | 'paused' | 'stopped' | 'paused-by-nixie';

// The controls in the row above the messages. Interrupt stands beside Send.
export type ConversationControl = 'pause' | 'resume' | 'stop' | 'restart';
