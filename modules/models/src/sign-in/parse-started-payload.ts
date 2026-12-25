import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { SIGN_IN_KINDS } from '../constants.ts';

const started = z.object({ address: z.string(), code: z.string(), handle: z.string() });

export type StartedPayload = z.infer<typeof started>;

// The one reader of what the start of a sign-in seals.
export function parseStartedPayload(payload: unknown): StartedPayload {
  return parseStored(SIGN_IN_KINDS.started, started, payload);
}
