import { parseStored } from '@heynixie/kernel';
import type { ActionID } from '@heynixie/kernel';
import { z } from 'zod';

const signedInClearSchema = z.object({
  ref: z.string(),

  // null when no action signed in, so nothing that you approved covers it
  actionID: z.custom<ActionID>((value) => typeof value === 'string').nullable(),
});

export type SignedInClear = z.output<typeof signedInClearSchema>;

// Which action signed in with a secret, which stays readable after an erasure.
export function parseSignedInClear(eventKind: string, clear: unknown): SignedInClear {
  return parseStored(eventKind, signedInClearSchema, clear);
}
