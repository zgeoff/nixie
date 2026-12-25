import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { WEB_KINDS } from '../constants.ts';

const linkedClear = z.object({
  transcriptID: z.string(),
  firstNumber: z.int().positive(),

  // a fingerprint for each URL, in the order of the URLs
  urlKeys: z.array(z.string()).min(1),
});

export type LinkedClear = z.infer<typeof linkedClear>;

export function parseLinkedClear(clear: unknown): LinkedClear {
  return parseStored(WEB_KINDS.linked, linkedClear, clear);
}
