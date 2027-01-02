import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { PROVIDER_KINDS } from '../constants.ts';

const connected = z.strictObject({
  provider: z.string(),

  by: z.literal('you'),
  actionID: z.string(),

  // The first characters of the credential's keyed digest, for the user to tell two keys apart.
  fingerprint: z.string(),
  lastDay: z.string().exactOptional(),
});

const refused = z.object({ provider: z.string(), atMs: z.int() });
const providerAlone = z.object({ provider: z.string() });

export type ProviderClear =
  | { readonly kind: typeof PROVIDER_KINDS.connected; readonly clear: z.infer<typeof connected> }
  | { readonly kind: typeof PROVIDER_KINDS.keyRefused; readonly clear: z.infer<typeof refused> }
  | {
      readonly kind: typeof PROVIDER_KINDS.keyAccepted | typeof PROVIDER_KINDS.disconnected;
      readonly clear: z.infer<typeof providerAlone>;
    };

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
    .with(PROVIDER_KINDS.keyAccepted, PROVIDER_KINDS.disconnected, (matched) => ({
      kind: matched,
      clear: parseStored(matched, providerAlone, clear),
    }))
    .otherwise(() => {
      throw new Error(`${kind} is not an event kind of a model provider`);
    });
}
