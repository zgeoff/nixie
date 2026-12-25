import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import { readNewWaitID } from './read-new-wait-id.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// Tasks that wait for one time or for a time that repeats. One wait is set again, one stopped, and one
// has its next time skipped and moved.
export const TIME_STORY: StoryPart = {
  feature: 'time',
  write: async (nixie) => {
    await writeOneTime(nixie);
    await writeRepeats(nixie);
  },
  reads: [
    // The next time shows here.
    { operation: 'tasks.list', input: { include: 'all' } },
  ],
};

const DUE_TIMERS = 'timers.due-timers';

async function writeOneTime(nixie: StoryNixie): Promise<void> {
  await writeWaitingTask(nixie, 'Check the frost', {
    on: 'time.at',
    match: { at: STORY_START_MS + HOUR_MS },
  });

  const stopped = await writeWaitingTask(nixie, 'Air the greenhouse', {
    on: 'time.at',
    match: { at: STORY_START_MS + 200 * HOUR_MS },
  });

  await nixie.act('tasks.stop', { taskID: stopped });

  // It comes late, as after nixie was off.
  nixie.advance(3 * HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);

  await writeWaitingTask(nixie, 'Order the seeds', {
    on: 'time.at',
    match: { at: STORY_START_MS + 400 * HOUR_MS },
  });
}

const createdTask = z.object({ taskID: z.string() });

async function writeWaitingTask(
  nixie: StoryNixie,
  name: string,
  when: Readonly<Record<string, JsonValue>>,
): Promise<string> {
  const created = await nixie.act('tasks.create', {
    name,
    brief: 'Say how it went.',
    when,
    actions: [],
  });

  return createdTask.parse(created).taskID;
}

async function writeRepeats(nixie: StoryNixie): Promise<void> {
  await writeWaitingTask(nixie, 'Count the slugs', buildDaily('20:00'));

  const waitID = await readNewWaitID(nixie);

  await nixie.act('time.skip', { triggerID: waitID });
  await nixie.act('time.postpone', { triggerID: waitID, until: STORY_START_MS + 36 * HOUR_MS });

  // The same task again sets its wait again.
  await writeWaitingTask(nixie, 'Turn the compost', buildDaily('19:00'));
  await writeWaitingTask(nixie, 'Turn the compost', buildDaily('18:00'));

  const forgotten = await writeWaitingTask(nixie, 'Hide the birthday trowel', buildDaily('17:00'));

  await nixie.act('tasks.forget', { taskID: forgotten });

  nixie.advance(48 * HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);
}

function buildDaily(at: string): Readonly<Record<string, JsonValue>> {
  return {
    on: 'time.repeats',
    match: { schedule: { repeat: { frequency: 'daily', at: [at] } } },
  };
}
