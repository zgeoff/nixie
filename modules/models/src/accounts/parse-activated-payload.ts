import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { ACCOUNT_KINDS } from './accounts-projection.ts';

const activated = z.object({ account: z.string().optional() });

export function parseActivatedPayload(payload: unknown): z.infer<typeof activated> {
  return parseStored(ACCOUNT_KINDS.activated, activated, payload);
}
