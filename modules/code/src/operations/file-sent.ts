import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';

const value = z.object({ text: z.string(), fileIDs: z.array(field.file()) });

// A file handed to the user with a caption, which only their own view shows.
export const fileSent = threads.messages.type({
  value,
  hasWords: true,
  isForUser: true,
});
