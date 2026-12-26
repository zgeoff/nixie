import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { TIMER_KINDS } from '../constants.ts';

const storedArmed = z.object({ name: z.enum(['at', 'repeats']), timerKey: z.string() });

export type TimerClear =
  | { readonly kind: typeof TIMER_KINDS.armed; readonly clear: z.infer<typeof storedArmed> }
  | { readonly kind: typeof TIMER_KINDS.cleared };

// The one reader of what each event of a wait's timer keeps in the clear, in every shape a kept store
// holds. It throws UnreadableEventError for one that doesn't fit.
export function parseTimerClear(kind: string, clear: unknown): TimerClear {
  return match(kind)
    .returnType<TimerClear>()
    .with(TIMER_KINDS.armed, (named) => ({
      kind: named,
      clear: parseStored(named, storedArmed, clear),
    }))
    .with(TIMER_KINDS.cleared, (named) => ({ kind: named }))
    .otherwise(() => {
      throw new Error(`${kind} is not a time event kind`);
    });
}
