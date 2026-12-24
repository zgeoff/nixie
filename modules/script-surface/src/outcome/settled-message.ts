import { field } from '@heynixie/kernel';
import { threads } from '@heynixie/threads';
import { z } from 'zod';

// How a call turned out whose outcome nobody knew when the script went on.
export const settledMessage = threads.messages.type({
  value: z.object({
    operation: z.string(),
    became: z.string(),
    why: field.outsideText().exactOptional(),
  }),
  isForThread: true,
  formatWords: (shown) =>
    `A script that you started called ${shown.operation}, and nobody knew whether it happened. It is settled now: ${shown.became}${shown.why === undefined ? '' : `: ${shown.why}`}.`,
});
