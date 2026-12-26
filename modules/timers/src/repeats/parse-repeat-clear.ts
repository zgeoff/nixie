import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { repeatEventKinds } from '../constants.ts';

const storedSet = z.object({ topic: z.string(), afterMs: z.int() });

const storedArmed = z.object({
  afterMs: z.int(),
  handledKey: z.string().nullable(),
  slotMs: z.int().nullable(),
  timerKey: z.string().nullable(),
  zone: z.string().nullable(),
  isPostponed: z.boolean(),
});

type Kinds = typeof repeatEventKinds;

export type RepeatClear =
  | { readonly kind: Kinds['set']; readonly clear: z.infer<typeof storedSet> }
  | { readonly kind: Kinds['armed']; readonly clear: z.infer<typeof storedArmed> }
  | { readonly kind: Kinds['ended'] };

// The one reader of what each event of a repeat keeps in the clear, in every shape a kept store
// holds. It throws UnreadableEventError for one that doesn't fit.
export function parseRepeatClear(kind: string, clear: unknown): RepeatClear {
  return match(kind)
    .returnType<RepeatClear>()
    .with(repeatEventKinds.set, (named) => ({
      kind: named,
      clear: parseStored(named, storedSet, clear),
    }))
    .with(repeatEventKinds.armed, (named) => ({
      kind: named,
      clear: parseStored(named, storedArmed, clear),
    }))
    .with(repeatEventKinds.ended, (named) => ({ kind: named }))
    .otherwise(() => {
      throw new Error(`${kind} is not a repeat's event kind`);
    });
}
