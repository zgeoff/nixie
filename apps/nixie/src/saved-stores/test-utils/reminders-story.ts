import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// One reminder that came, one moved, one cancelled and one forgotten.
export const REMINDERS_STORY: StoryPart = {
  feature: 'reminders',
  write: async (nixie) => {
    await writeReminder(nixie, 'Water the tulips', 1);

    const moved = await writeReminder(nixie, 'Order the seed potatoes', 48);
    const cancelled = await writeReminder(nixie, 'Sharpen the shears', 49);
    const forgotten = await writeReminder(nixie, 'Hide the birthday trowel', 50);

    await nixie.act('reminders.reschedule', {
      reminderID: moved,
      dueAtMs: STORY_START_MS + 72 * HOUR_MS,
    });

    await nixie.act('reminders.cancel', { reminderID: cancelled });
    await nixie.act('reminders.forget', { reminderID: forgotten });

    nixie.advance(HOUR_MS);

    await nixie.runWorker('timers.due-timers');
  },
  reads: [
    { operation: 'reminders.list', input: {} },
    { operation: 'reminders.list', input: { include: 'all' } },
  ],
};

const reminder = z.object({ reminderID: z.string() });

async function writeReminder(nixie: StoryNixie, text: string, hours: number): Promise<JsonValue> {
  const set = await nixie.act('reminders.set', {
    text,
    dueAtMs: STORY_START_MS + hours * HOUR_MS,
  });

  return reminder.parse(set).reminderID;
}
