import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import { timerEventKinds } from '../constants.ts';
import type { TimerSetPayload } from '../types.ts';

const storedSet = z.object({
  key: z.string(),
  topic: z.string(),
  dueAtMs: z.int(),

  // The feature that set the timer reads its own payload.
  payload: z.custom<JsonObject>((value) => isRecord(value) && !Array.isArray(value)),
});

// The one reader of what a timer was set to do. It throws UnreadableEventError for one that doesn't
// fit.
export function parseTimerSetPayload(payload: unknown): TimerSetPayload {
  return parseStored(timerEventKinds.set, storedSet, payload);
}
