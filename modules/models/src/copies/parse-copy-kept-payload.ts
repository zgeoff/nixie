import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { COPY_KINDS } from './constants.ts';

const payload = z.object({ key: z.base64() });

// The one reader of what the record of a kept copy seals.
export function parseCopyKeptPayload(stored: unknown): z.infer<typeof payload> {
  return parseStored(COPY_KINDS.kept, payload, stored);
}
