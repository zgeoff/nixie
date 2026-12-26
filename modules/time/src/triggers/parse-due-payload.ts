import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import type { TriggerName } from '../types.ts';

const storedDue = z.object({ waitID: z.string(), name: z.enum(['at', 'repeats']) });

interface DuePayload {
  readonly waitID: string;
  readonly name: TriggerName;
}

// The one reader of what each timer of a wait carries back when it comes due. The event of the timer
// keeps it, so it takes every shape a kept store holds.
export function parseDuePayload(payload: unknown): DuePayload {
  return parseStored('timers.set', storedDue, payload);
}
