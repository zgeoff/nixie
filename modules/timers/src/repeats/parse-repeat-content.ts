import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import { repeatEventKinds } from '../constants.ts';
import type { RepeatSchedule } from '../schedule/types.ts';

export interface RepeatContent {
  readonly schedule: RepeatSchedule;
  readonly payload: JsonObject;
}

const weekday = z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);
const nthWeekday = z.object({ day: weekday, nth: z.number().exactOptional() });
const dayOfRepeat = z.union([weekday, nthWeekday]);

const repeat = z.object({
  frequency: z.enum(['minutely', 'hourly', 'daily', 'weekly', 'monthly', 'yearly']),
  interval: z.number().exactOptional(),
  byDay: z.array(dayOfRepeat).exactOptional(),
  byMonthDay: z.array(z.number()).exactOptional(),
  byMonth: z.array(z.number()).exactOptional(),
  at: z.array(z.string()).exactOptional(),
  starts: z.string().exactOptional(),
});

const hours = z.object({ from: z.string(), until: z.string() });

const storedContent = z.object({
  schedule: z.object({
    repeat,
    hours: hours.exactOptional(),
    zone: z.string(),
    catchUp: z.enum(['once', 'skip']),
  }),

  // The feature that set the repeat reads its own payload.
  payload: z.custom<JsonObject>((value) => isRecord(value) && !Array.isArray(value)),
});

// The one reader of the schedule and the payload that a repeat was set with. It throws
// UnreadableEventError for one that doesn't fit, since a schedule read in part would come at times
// that nobody asked for.
export function parseRepeatContent(payload: unknown): RepeatContent {
  return parseStored(repeatEventKinds.set, storedContent, payload);
}
