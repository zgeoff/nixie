import { messageType } from '@heynixie/threads';
import { z } from 'zod';

const sentFile = z.object({
  file: z.string(),
  name: z.string(),
  bytes: z.int(),
  mediaType: z.string(),
});

// A file shown to the user, with its caption. v1's model never read that one was sent.
const sent = messageType({
  value: z.object({ text: z.string(), file: sentFile }),
  isForUser: true,
});

export const CODE_MESSAGES = { sent } as const;
