import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { sitesSchema } from '../binding/sites-schema.ts';
import type { OwnSites } from './own-sites.ts';
import { keptSignInSchema } from './sign-in-schema.ts';

const sitesPayloadSchema = z.object({
  sites: sitesSchema.exactOptional(),
  signIn: keptSignInSchema.exactOptional(),
});

// Where one secret may go, and how it is renewed, as its event seals them.
export function parseSitesPayload(eventKind: string, payload: JsonObject): OwnSites {
  return parseStored(eventKind, sitesPayloadSchema, payload);
}
