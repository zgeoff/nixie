import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// Triggers that wait for one time or for a time that repeats. One wait is set again, one stopped, and one
// has its next time skipped and moved.
export const TIME_STORY: StoryPart = {
  feature: 'time',
  write: async (nixie) => {
    await writeOneTime(nixie);
    await writeRepeats(nixie);
  },
  reads: [
    // The next time shows here.
    { operation: 'threads.list-waits', input: {} },
  ],
};

const DUE_TIMERS = 'timers.due-timers';

async function writeOneTime(nixie: StoryNixie): Promise<void> {
  await writeTimedTrigger(nixie, {
    on: 'time.at',
    match: { at: STORY_START_MS + HOUR_MS },
  });

  const stopped = await writeTimedTrigger(nixie, {
    on: 'time.at',
    match: { at: STORY_START_MS + 200 * HOUR_MS },
  });

  await nixie.act('threads.stop-wait', { triggerID: stopped });

  // It comes late, as after nixie was off.
  nixie.advance(3 * HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);

  await writeTimedTrigger(nixie, {
    on: 'time.at',
    match: { at: STORY_START_MS + 400 * HOUR_MS },
  });
}

const trigger = z.object({ triggerID: z.string() });

async function writeTimedTrigger(
  nixie: StoryNixie,
  when: Readonly<Record<string, JsonValue>>,
): Promise<string> {
  const made = await nixie.actAs('assistant', 'threads.wait', { when });

  return trigger.parse(made).triggerID;
}

async function writeRepeats(nixie: StoryNixie): Promise<void> {
  const waitID = await writeTimedTrigger(nixie, buildDaily('20:00'));

  await nixie.act('time.skip', { triggerID: waitID });
  await nixie.act('time.postpone', { triggerID: waitID, until: STORY_START_MS + 36 * HOUR_MS });

  await writeTimedTrigger(nixie, buildDaily('19:00'));
  await writeTimedTrigger(nixie, buildDaily('19:00'));

  const stopped = await writeTimedTrigger(nixie, buildDaily('17:00'));

  await nixie.act('threads.stop-wait', { triggerID: stopped });

  nixie.advance(48 * HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);
}

function buildDaily(at: string): Readonly<Record<string, JsonValue>> {
  return {
    on: 'time.repeats',
    match: { schedule: { repeat: { frequency: 'daily', at: [at] } } },
  };
}
