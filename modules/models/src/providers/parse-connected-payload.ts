import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { PROVIDER_KINDS } from '../constants.ts';

// Who signed in, for a sign-in with a code.
const connected = z.object({ account: z.string().optional() });

// The one reader of what a connect seals.
export function parseConnectedPayload(payload: unknown): z.infer<typeof connected> {
  return parseStored(PROVIDER_KINDS.connected, connected, payload);
}
