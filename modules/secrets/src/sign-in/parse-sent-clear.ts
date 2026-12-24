import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

const sentClearSchema = z.object({ mayHaveLeft: z.boolean() });

type SentClear = z.output<typeof sentClearSchema>;

// Whether a sign-in's code may have left nixie.
export function parseSentClear(eventKind: string, clear: unknown): SentClear {
  return parseStored(eventKind, sentClearSchema, clear);
}
