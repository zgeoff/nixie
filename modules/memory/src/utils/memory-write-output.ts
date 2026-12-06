import { wholeNumber } from '@heynixie/tools/definition';
import { z } from 'zod';

export const memoryWriteOutput = z.strictObject({
  status: z.enum(['applied', 'proposed']),
  itemID: z.string().exactOptional(),
  version: wholeNumber().exactOptional(),
  proposalID: z.string().exactOptional(),
  reason: z.string().exactOptional(),
  merged: z.boolean().exactOptional(),
});
