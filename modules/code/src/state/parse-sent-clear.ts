import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

const storedSent = z.object({ file: z.string() });

// The file that a stored sending names in the clear, whether nixie sent it here or it was imported.
export function parseSentClear(kind: string, clear: unknown): z.infer<typeof storedSent> {
  return parseStored(kind, storedSent, clear);
}
