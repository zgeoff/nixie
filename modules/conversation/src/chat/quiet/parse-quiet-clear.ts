import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { QUIET_KINDS } from '../constants.ts';

const storedArmed = z.object({ timerKey: z.string(), afterMs: z.int() });

export type QuietClear =
  | { readonly kind: typeof QUIET_KINDS.armed; readonly clear: z.infer<typeof storedArmed> }
  | { readonly kind: typeof QUIET_KINDS.cleared };

// The one reader of what each event of a wait for a quiet conversation keeps in the clear, in every
// shape a kept store holds. It throws UnreadableEventError for one that doesn't fit.
export function parseQuietClear(kind: string, clear: unknown): QuietClear {
  return match(kind)
    .returnType<QuietClear>()
    .with(QUIET_KINDS.armed, (named) => ({
      kind: named,
      clear: parseStored(named, storedArmed, clear),
    }))
    .with(QUIET_KINDS.cleared, (named) => ({ kind: named }))
    .otherwise(() => {
      throw new Error(`${kind} is not a quiet event kind`);
    });
}
