import { threads } from '@heynixie/threads';
import { z } from 'zod';

// Nothing sends this. Installed stores hold it, from when a forget told the agent.
export const noteForgotten = threads.messages.type({
  isForThread: true,
  pickShownAs: () => 'events',
  value: z.object({ shortID: z.string(), ownerName: z.string() }),
  formatWords: (shown) => `${shown.ownerName} forgot note ${shown.shortID}`,
});
