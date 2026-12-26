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

// The one reader of each reminders event. It throws UnreadableEventError for one that doesn't fit.
// An importer checks what it builds here.
export function parseReminderEvent(kind: string, payload: JsonObject): ReminderEvent {
  return match(kind)
    .returnType<ReminderEvent>()
    .with('reminders.set', 'reminders.edited', (named) => ({
      kind: named,
      payload: parseStored(named, storedContent, payload),
    }))
    .with('reminders.delivered', 'reminders.cancelled', (named) => ({ kind: named }))
    .otherwise(() => {
      throw new Error(`${kind} is not a reminders event kind`);
    });
}
