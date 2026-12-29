import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { scheduleSchema } from '@heynixie/timers';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { ReminderEvent } from '../types.ts';

const words = z.string().refine((text) => text.trim() !== '');

const storedWhen = z.union([
  z.object({ at: z.int().positive() }),
  z.object({ schedule: scheduleSchema }),
]);

const storedContent = z.object({
  name: words,
  note: words,
  when: storedWhen,
});

const destination = z.object({ threadID: words });
const storedSet = storedContent.extend({ destination: destination.optional() });
const storedHeld = z.object({ reason: words });

// The one reader of each reminders event. It throws UnreadableEventError for one that doesn't fit.
export function parseReminderEvent(kind: string, payload: JsonObject): ReminderEvent {
  return match(kind)
    .returnType<ReminderEvent>()
    .with('reminders.destination-imported', (named) => ({
      kind: named,
      payload: parseStored(named, destination, payload),
    }))
    .with('reminders.set', (named) => ({
      kind: named,
      payload: parseStored(named, storedSet, payload),
    }))
    .with('reminders.held', (named) => ({
      kind: named,
      payload: parseStored(named, storedHeld, payload),
    }))
    .with('reminders.edited', (named) => ({
      kind: named,
      payload: parseStored(named, storedContent, payload),
    }))
    .with('reminders.delivered', 'reminders.cancelled', (named) => ({ kind: named }))
    .otherwise(() => {
      throw new Error(`${kind} is not a reminders event kind`);
    });
}
