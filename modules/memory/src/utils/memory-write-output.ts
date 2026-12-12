import { wholeNumber } from '@heynixie/tools/definition';
import { z } from 'zod';

export const memoryWriteOutput = z.strictObject({
  status: z.literal('applied'),
  itemID: z.string(),
  version: wholeNumber(),
});
