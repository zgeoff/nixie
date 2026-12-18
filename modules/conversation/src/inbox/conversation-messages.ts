import { messageType } from '@heynixie/threads';
import { z } from 'zod';

// Words another feature delivered to the conversation. type is the element that holds each sender's
// words, which the distribution chooses.
export const received = messageType({
  value: z.object({ sender: z.string(), type: z.string(), text: z.string() }),
  words: (shown) => shown.text,
  shownAs: (value) => value.type,
});

export const CONVERSATION_MESSAGES = { received } as const;
