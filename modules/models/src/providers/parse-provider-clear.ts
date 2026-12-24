import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { PROVIDER_KINDS } from '../constants.ts';

const connected = z.object({
  provider: z.string(),
  by: z.enum(['you', 'deployment']),
  actionID: z.string().nullable(),

  // The first characters of the credential's keyed digest, for the user to tell two keys apart.
  fingerprint: z.string(),
  lastDay: z.string().exactOptional(),

  // Where the deployment's key goes. It belongs to the server at this address and to no other.
  origin: z.string().exactOptional(),
});

const refused = z.object({ provider: z.string(), atMs: z.int() });

const capReached = z.object({
  provider: z.string(),
  model: z.string(),

  // billing for no credit left, quota for a plan that is used up.
  by: z.enum(['billing', 'quota']),
  atMs: z.int(),
});

const capEnded = z.object({ provider: z.string() });
const disconnected = z.object({ provider: z.string() });
const taken = z.object({ provider: z.string(), digest: z.string() });

export type ProviderClear =
  | { readonly kind: typeof PROVIDER_KINDS.connected; readonly clear: z.infer<typeof connected> }
  | { readonly kind: typeof PROVIDER_KINDS.keyRefused; readonly clear: z.infer<typeof refused> }
  | {
      readonly kind: typeof PROVIDER_KINDS.disconnected;
      readonly clear: z.infer<typeof disconnected>;
    }
  | { readonly kind: typeof PROVIDER_KINDS.keyTaken; readonly clear: z.infer<typeof taken> }
  | { readonly kind: typeof PROVIDER_KINDS.capReached; readonly clear: z.infer<typeof capReached> }
  | { readonly kind: typeof PROVIDER_KINDS.capEnded; readonly clear: z.infer<typeof capEnded> };

// The one reader of what the events of a provider keep in the clear.
export function parseProviderClear(kind: string, clear: unknown): ProviderClear {
  return match(kind)
    .returnType<ProviderClear>()
    .with(PROVIDER_KINDS.connected, (named) => ({
      kind: named,
      clear: parseStored(named, connected, clear),
    }))
    .with(PROVIDER_KINDS.keyRefused, (named) => ({
      kind: named,
      clear: parseStored(named, refused, clear),
    }))
    .with(PROVIDER_KINDS.disconnected, (named) => ({
      kind: named,
      clear: parseStored(named, disconnected, clear),
    }))
    .with(PROVIDER_KINDS.keyTaken, (named) => ({
      kind: named,
      clear: parseStored(named, taken, clear),
    }))
    .with(PROVIDER_KINDS.capReached, (named) => ({
      kind: named,
      clear: parseStored(named, capReached, clear),
    }))
    .with(PROVIDER_KINDS.capEnded, (named) => ({
      kind: named,
      clear: parseStored(named, capEnded, clear),
    }))
    .otherwise(() => {
      throw new Error(`${kind} is not an event kind of a model provider`);
    });
}
