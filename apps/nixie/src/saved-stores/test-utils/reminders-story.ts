import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// One reminder that came, one edited, one cancelled and one forgotten, and a repeat with a time
// skipped, a time moved and a time that came.
export const REMINDERS_STORY: StoryPart = {
  feature: 'reminders',
  write: async (nixie) => {
    const repeat = await writeRepeat(nixie);

    await writeReminder(nixie, 'Water the tulips', 1);

    const moved = await writeReminder(nixie, 'Order the seed potatoes', 48);
    const cancelled = await writeReminder(nixie, 'Sharpen the shears', 49);
    const forgotten = await writeReminder(nixie, 'Hide the birthday trowel', 50);

    await nixie.act('reminders.edit', {
      reminderID: moved,
      name: 'Potatoes',
      when: { at: STORY_START_MS + 72 * HOUR_MS },
    });

    await nixie.act('reminders.cancel', { reminderID: cancelled });
    await nixie.act('reminders.forget', { reminderID: forgotten });

    nixie.advance(HOUR_MS);

    await nixie.runWorker('timers.due-timers');
    await nixie.act('reminders.skip', { reminderID: repeat });

    await nixie.act('reminders.snooze', {
      reminderID: repeat,
      untilMs: STORY_START_MS + 3.5 * HOUR_MS,
    });
  },
  reads: [{ operation: 'reminders.list', input: {} }],
};

const reminder = z.object({ reminderID: z.string() });

// It starts with the story's hour, so its first time comes with the first one-time reminder.
async function writeRepeat(nixie: StoryNixie): Promise<JsonValue> {
  const set = await nixie.act('reminders.set', {
    threadID: 'conversation',
    name: 'Vents',
    note: 'Open the vents',
    when: { schedule: { repeat: { frequency: 'hourly' } } },
  });

  return reminder.parse(set).reminderID;
}

async function writeReminder(nixie: StoryNixie, note: string, hours: number): Promise<JsonValue> {
  const set = await nixie.act('reminders.set', {
    threadID: 'conversation',
    name: 'Garden',
    note,
    when: { at: STORY_START_MS + hours * HOUR_MS },
  });

  return reminder.parse(set).reminderID;
}
