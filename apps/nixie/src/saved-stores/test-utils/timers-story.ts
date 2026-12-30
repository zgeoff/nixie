import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import { readNewWaitID } from './read-new-wait-id.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// Reminders that come, move and go, and tasks that wait for a time that repeats: in each kind of
// schedule, skipped, moved, passed over and stopped.
export const TIMERS_STORY: StoryPart = {
  feature: 'timers',
  write: async (nixie) => {
    await writeSingleTimes(nixie);
    await writeSchedules(nixie);
    await writeMoves(nixie);
    await writeScheduledThreads(nixie);
  },
  reads: [
    { operation: 'reminders.list', input: {} },
    { operation: 'conversation.list-schedules', input: {} },

    // A task shows the next time of its schedule.
    { operation: 'tasks.list', input: {} },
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

// One schedule for each field that a repeat takes.
async function writeSchedules(nixie: StoryNixie): Promise<void> {
  await writeRepeatingTask(nixie, 'Open the vents', {
    repeat: { frequency: 'hourly', interval: 2, starts: '2026-03-02' },
    hours: { from: '09:00', until: '17:00' },
    zone: 'Europe/Lisbon',
    catchUp: 'skip',
  });

  await writeRepeatingTask(nixie, 'Check the shed', { repeat: { frequency: 'hourly' } });

  await writeRepeatingTask(nixie, 'Turn the compost', {
    repeat: { frequency: 'weekly', byDay: ['mon', 'thu'], at: ['08:00'], starts: '2026-03-09' },
  });

  await writeRepeatingTask(nixie, 'Clean the pots', {
    repeat: { frequency: 'monthly', byDay: [{ day: 'sat', nth: 1 }], at: ['10:00'] },
  });

  await writeRepeatingTask(nixie, 'Order the seeds', {
    repeat: { frequency: 'yearly', byMonth: [1], byMonthDay: [15], at: ['10:00'] },
  });
}

const createdTask = z.object({ taskID: z.string() });

async function writeRepeatingTask(
  nixie: StoryNixie,
  name: string,
  schedule: JsonValue,
): Promise<string> {
  const created = await nixie.act('tasks.create', {
    name,
    brief: 'Say how it went.',
    when: { on: 'time.repeats', match: { schedule } },
    actions: [],
  });

  return createdTask.parse(created).taskID;
}

// One time is skipped, the next moved, and one comes. The vents' time passes while nixie is off.
async function writeMoves(nixie: StoryNixie): Promise<void> {
  const taskID = await writeRepeatingTask(nixie, 'Count the slugs', {
    repeat: { frequency: 'daily', at: ['20:00'] },
  });

  const waitID = await readNewWaitID(nixie);

  await nixie.act('time.skip', { triggerID: waitID });
  await nixie.act('time.postpone', { triggerID: waitID, until: STORY_START_MS + 36 * HOUR_MS });

  nixie.advance(48 * HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);
  await nixie.act('tasks.stop', { taskID });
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
