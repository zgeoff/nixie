import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { bindingSchema } from '../binding/binding-schema.ts';
import type { OwnSites } from './own-sites.ts';
import { signInSchema } from './sign-in-schema.ts';

const sitesPayloadSchema = z.object({
  sites: bindingSchema.exactOptional(),
  signIn: signInSchema.exactOptional(),
});

// Where one secret may go, and how it is renewed, as its event seals them.
export function parseSitesPayload(eventKind: string, payload: JsonObject): OwnSites {
  return parseStored(eventKind, sitesPayloadSchema, payload);
}
