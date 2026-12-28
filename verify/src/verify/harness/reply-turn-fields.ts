import { z } from 'zod';

// The fields of a scripted reply that say whose turn it answers, and how that turn ends.
export const replyTurnFields = {
  // the words that end the turn; a silent turn ends with none
  text: z.string().min(1).optional(),
  silent: z.boolean().optional(),

  // whose turn this answers: the open task with that name, the side thread whose first message
  // starts with those words, or the conversation; absent, any turn takes it
  as: z.string().min(1).optional(),
  inThread: z.string().min(1).optional(),
  inConversation: z.boolean().optional(),

  // how long the model keeps its reply open in real time, once it has sent the words
  holdSeconds: z.int().min(1).max(300).optional(),

  // what the small model answers when nixie asks what the turn is doing
  workingLine: z.string().min(1).optional(),

  // what the model writes before its first tool call, in the same answer as the call
  sayFirst: z.string().min(1).optional(),
} as const;
