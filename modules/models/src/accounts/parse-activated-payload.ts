import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { ACCOUNT_KINDS } from './accounts-projection.ts';

// Who signed in, for a sign-in with a code.
const activated = z.object({ account: z.string().optional() });

// The one reader of what a connect seals.
export function parseActivatedPayload(payload: unknown): z.infer<typeof activated> {
  return parseStored(ACCOUNT_KINDS.activated, activated, payload);
}
