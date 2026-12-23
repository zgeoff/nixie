import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { ReminderEvent } from '../types.ts';

const id = z.string().min(1);
const dueAtMs = z.int().positive();

const storedSet = z.object({
  reminderID: id,
  occurrenceID: id,
  ownerID: id,
  text: z.string().refine((text) => text.trim() !== ''),
  dueAtMs,
});

const storedRescheduled = z.object({ occurrenceID: id, dueAtMs });
const storedDelivered = z.object({ occurrenceID: id, receipt: z.string().nullable() });
const storedCancelled = z.object({ occurrenceID: id });

// The one reader of each reminders event. It takes every shape a kept store holds and gives today's,
// and throws UnreadableEventError for one that doesn't fit. An importer checks what it builds here.
export function parseReminderEvent(kind: string, payload: JsonObject): ReminderEvent {
  return match(kind)
    .returnType<ReminderEvent>()
    .with('reminders.set', (named) => ({
      kind: named,
      payload: parseStored(named, storedSet, payload),
    }))
    .with('reminders.rescheduled', (named) => ({
      kind: named,
      payload: parseStored(named, storedRescheduled, payload),
    }))
    .with('reminders.delivered', (named) => ({
      kind: named,
      payload: parseStored(named, storedDelivered, payload),
    }))
    .with('reminders.cancelled', (named) => ({
      kind: named,
      payload: parseStored(named, storedCancelled, payload),
    }))
    .otherwise(() => {
      throw new Error(`${kind} is not a reminders event kind`);
    });
}
