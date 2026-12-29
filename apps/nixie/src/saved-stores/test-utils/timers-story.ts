import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// Reminders come, move and go. Schedules open fresh threads at repeating times.
export const TIMERS_STORY: StoryPart = {
  feature: 'timers',
  write: async (nixie) => {
    await writeSingleTimes(nixie);
    await writeOpening(nixie);
    await writeSchedules(nixie);
    await writeMoves(nixie);
    await writeScheduledThreads(nixie);
  },
  reads: [
    { operation: 'reminders.list', input: {} },
    { operation: 'conversation.list-schedules', input: {} },

    { operation: 'conversation.list-schedules', input: {} },
  ],
};

const DUE_TIMERS = 'timers.due-timers';

async function writeSingleTimes(nixie: StoryNixie): Promise<void> {
  await writeReminder(nixie, 'Water the tulips', 1);

  const moved = await writeReminder(nixie, 'Order the seed potatoes', 200);
  const cancelled = await writeReminder(nixie, 'Sharpen the shears', 200);
  const forgotten = await writeReminder(nixie, 'Hide the birthday trowel', 200);

  await nixie.act('reminders.edit', {
    reminderID: moved,
    when: { at: STORY_START_MS + 300 * HOUR_MS },
  });

  await nixie.act('reminders.cancel', { reminderID: cancelled });
  await nixie.act('reminders.forget', { reminderID: forgotten });

  nixie.advance(HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);
}

const setReminder = z.object({ reminderID: z.string() });

async function writeReminder(nixie: StoryNixie, note: string, hours: number): Promise<string> {
  const set = await nixie.act('reminders.set', {
    threadID: 'conversation',
    name: 'Garden',
    note,
    when: { at: STORY_START_MS + hours * HOUR_MS },
  });

  return setReminder.parse(set).reminderID;
}

const createdSchedule = z.object({ scheduleID: z.string() });

async function writeOpening(nixie: StoryNixie): Promise<void> {
  const scheduled = await nixie.act('conversation.schedule', {
    message: 'Check the greenhouse.',
    when: { at: STORY_START_MS + 2 * HOUR_MS },
  });

  const scheduleID = createdSchedule.parse(scheduled).scheduleID;

  await nixie.act('conversation.edit-schedule', {
    scheduleID,
    message: 'Check the greenhouse roof.',
  });

  const cancelled = await nixie.act('conversation.schedule', {
    message: 'Count the pots.',
    when: { at: STORY_START_MS + 3 * HOUR_MS },
  });

  await nixie.act('conversation.cancel-schedule', {
    scheduleID: createdSchedule.parse(cancelled).scheduleID,
  });
}

// One schedule for each field that a repeat takes.
async function writeSchedules(nixie: StoryNixie): Promise<void> {
  await writeRepeatingThread(nixie, 'Open the vents', {
    repeat: { frequency: 'hourly', interval: 2, starts: '2026-03-02' },
    hours: { from: '09:00', until: '17:00' },
    zone: 'Europe/Lisbon',
    catchUp: 'skip',
  });

  await writeRepeatingThread(nixie, 'Check the shed', { repeat: { frequency: 'hourly' } });

  await writeRepeatingThread(nixie, 'Turn the compost', {
    repeat: { frequency: 'weekly', byDay: ['mon', 'thu'], at: ['08:00'], starts: '2026-03-09' },
  });

  await writeRepeatingThread(nixie, 'Clean the pots', {
    repeat: { frequency: 'monthly', byDay: [{ day: 'sat', nth: 1 }], at: ['10:00'] },
  });

  await writeRepeatingThread(nixie, 'Order the seeds', {
    repeat: { frequency: 'yearly', byMonth: [1], byMonthDay: [15], at: ['10:00'] },
  });
}

async function writeRepeatingThread(
  nixie: StoryNixie,
  name: string,
  schedule: JsonValue,
): Promise<void> {
  await nixie.act('conversation.schedule', {
    message: `${name}\nSay how it went.`,
    when: { schedule },
  });
}

// Skip one reminder, move its next time and let it come due before cancelling.
async function writeMoves(nixie: StoryNixie): Promise<void> {
  const repeating = await nixie.act('reminders.set', {
    threadID: 'conversation',
    name: 'Garden',
    note: 'Count the slugs',
    when: { schedule: { repeat: { frequency: 'daily', at: ['04:00'] } } },
  });

  const reminderID = setReminder.parse(repeating).reminderID;

  await nixie.act('reminders.skip', { reminderID });
  await nixie.act('reminders.snooze', { reminderID, untilMs: STORY_START_MS + 47 * HOUR_MS });

  nixie.advance(48 * HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);
  await nixie.act('reminders.cancel', { reminderID });
}

const scheduledThread = z.object({ scheduleID: z.string() });

async function writeScheduledThreads(nixie: StoryNixie): Promise<void> {
  const openingAtMs = STORY_START_MS + 50 * HOUR_MS;

  const opening = await nixie.act('conversation.schedule', {
    message: 'Count the unlabelled seed packets.',
    when: { at: openingAtMs },
  });

  const cancelled = await nixie.act('conversation.schedule', {
    message: 'List spare pots.',
    when: { at: openingAtMs },
  });

  await nixie.act('conversation.edit-schedule', {
    scheduleID: scheduledThread.parse(opening).scheduleID,
    message: 'Count the unlabelled seed packets and trays.',
  });

  await nixie.act('conversation.cancel-schedule', {
    scheduleID: scheduledThread.parse(cancelled).scheduleID,
  });

  nixie.advance(HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);
}
