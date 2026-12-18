// The system-message type v1 showed the model for each sender's messages, so the model reads a new
// message as it read an imported one. A sender missing here shows as a plain message.
export const MESSAGE_TYPES = { reminders: 'reminder', tasks: 'task-messages' };

// A file the model sends shows to the owner only, as v1's file.send added nothing the model read and
// started no turn.
export const OWNER_ONLY_SENDERS = ['code'];
