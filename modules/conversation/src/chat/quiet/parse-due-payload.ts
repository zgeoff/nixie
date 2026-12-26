import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { quietMatch } from './quiet-match.ts';
import type { QuietMatch } from './quiet-match.ts';

// What the wait asks for, read past a field that this release doesn't know.
const storedDue = z.object({ waitID: z.string(), match: z.object(quietMatch.shape) });

interface DuePayload {
  readonly waitID: string;
  readonly match: QuietMatch;
}

// The one reader of what each timer of a wait carries back when it comes due. The event of the timer
// keeps it, so it takes every shape a kept store holds.
export function parseDuePayload(payload: unknown): DuePayload {
  return parseStored('timers.set', storedDue, payload);
}
