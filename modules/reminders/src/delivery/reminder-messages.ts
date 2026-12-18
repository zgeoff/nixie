import { messageType } from '@heynixie/threads';
import { z } from 'zod';

// A reminder whose time came, in the words the user gave it.
const due = messageType({
  value: z.object({ text: z.string() }),
  words: (shown) => shown.text,
  shownAs: () => 'reminder',
});

export const REMINDER_MESSAGES = { due } as const;
