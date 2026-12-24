import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { PROVIDER_KINDS, SIGN_IN_KINDS } from '../constants.ts';

const asked = z.object({ provider: z.string(), actionID: z.string(), expiresAtMs: z.int() });

const started = z.object({
  provider: z.string(),
  actionID: z.string(),
  everyMs: z.int(),
  expiresAtMs: z.int(),
});

const failed = z.object({ provider: z.string(), actionID: z.string() });

// A connect or a disconnect ends the provider's sign-in.
const settled = z.object({ provider: z.string() });

export type SignInClear =
  | { readonly kind: typeof SIGN_IN_KINDS.asked; readonly clear: z.infer<typeof asked> }
  | { readonly kind: typeof SIGN_IN_KINDS.started; readonly clear: z.infer<typeof started> }
  | { readonly kind: typeof SIGN_IN_KINDS.failed; readonly clear: z.infer<typeof failed> }
  | { readonly kind: 'settled'; readonly clear: z.infer<typeof settled> };

// The one reader of what the events of a sign-in keep in the clear.
export function parseSignInClear(kind: string, clear: unknown): SignInClear {
  return match(kind)
    .returnType<SignInClear>()
    .with(SIGN_IN_KINDS.asked, (named) => ({
      kind: named,
      clear: parseStored(named, asked, clear),
    }))
    .with(SIGN_IN_KINDS.started, (named) => ({
      kind: named,
      clear: parseStored(named, started, clear),
    }))
    .with(SIGN_IN_KINDS.failed, (named) => ({
      kind: named,
      clear: parseStored(named, failed, clear),
    }))
    .with(PROVIDER_KINDS.connected, PROVIDER_KINDS.disconnected, (named) => ({
      kind: 'settled',
      clear: parseStored(named, settled, clear),
    }))
    .otherwise(() => {
      throw new Error(`${kind} is not an event kind of a sign-in`);
    });
}
