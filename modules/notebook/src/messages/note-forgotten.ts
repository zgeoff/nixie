import { threads } from '@heynixie/threads';
import { z } from 'zod';

// The user forgot a note. It names the note by its short ID and never by its title. ownerName is the
// user's name at the start of a sentence.
export const noteForgotten = threads.messages.type({
  isForThread: true,
  pickShownAs: () => 'events',
  value: z.object({ shortID: z.string(), ownerName: z.string() }),
  formatWords: (shown) => `${shown.ownerName} forgot note ${shown.shortID}`,
});
