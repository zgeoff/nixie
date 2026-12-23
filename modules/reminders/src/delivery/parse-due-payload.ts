import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';

const id = z.string().min(1);
const storedDue = z.object({ reminderID: id, occurrenceID: id });

export interface DuePayload {
  readonly reminderID: string;
  readonly occurrenceID: string;
}

// The one reader of what the timer of a reminder carries back when it comes due. The event of the timer
// keeps it, so it takes every shape a kept store holds.
export function parseDuePayload(payload: unknown): DuePayload {
  return parseStored('timers.set', storedDue, payload);
}
