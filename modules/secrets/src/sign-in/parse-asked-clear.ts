import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

const askedClearSchema = z.object({
  expiresAtMs: z.number(),
  sessionID: z.string(),

  // the start of the ref that the token will have, which names the feature and the type
  holder: z.string(),
  stateDigest: z.string(),
});

type AskedClear = z.output<typeof askedClearSchema>;

// Whose sign-in started, and until when a return finishes it.
export function parseAskedClear(eventKind: string, clear: unknown): AskedClear {
  return parseStored(eventKind, askedClearSchema, clear);
}
