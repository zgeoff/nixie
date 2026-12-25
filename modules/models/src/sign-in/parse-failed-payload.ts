import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { SIGN_IN_KINDS } from '../constants.ts';

const failed = z.object({ reason: z.string() });

// The one reader of what a failed sign-in seals.
export function parseFailedPayload(payload: unknown): z.infer<typeof failed> {
  return parseStored(SIGN_IN_KINDS.failed, failed, payload);
}
