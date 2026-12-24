import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

const troubleClearSchema = z.object({
  ref: z.string(),
  version: z.number(),
  now: z.enum(['working', 'failing', 'ended']),
  reason: z.enum(['denied', 'refused', 'busy', 'no-answer']).exactOptional(),
});

export type TroubleClear = z.output<typeof troubleClearSchema>;

// Whether a sign-in's renewals work, since this version of its token.
export function parseTroubleClear(eventKind: string, clear: unknown): TroubleClear {
  return parseStored(eventKind, troubleClearSchema, clear);
}
