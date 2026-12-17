import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { TASKS_TIMER_TOPIC } from '../constants.ts';
import type { ArmedTimer, TasksScope, Timers } from '../types.ts';
import { pickNextTimer } from './pick-next-timer.ts';
import type { NextTimer } from './pick-next-timer.ts';

export interface ZonedNextTimer extends NextTimer {
  // The owner's zone when the trigger follows it, else null.
  readonly followedZone: string | null;
}

// A zone move can repeat at most one local day, which holds this many slots of a 5-minute repeat.
const MAX_FIRED_SLOTS = 300;

// Arms the timer of the job's next slot. A slot keys on its local date and time, so after the owner
// moves to an earlier zone the next slot can share the key of one that already fired: the job then
// arms the slot after it.
export async function writeNextTimer(
  tx: WriteTx<TasksScope>,
  timers: Timers,
  next: ZonedNextTimer,
): Promise<ArmedTimer> {
  let afterMs = next.afterMs;

  for (let attempt = 0; ; attempt += 1) {
    invariant(
      attempt < MAX_FIRED_SLOTS,
      () => `job ${next.jobID} found only fired slots ahead of it`,
    );

    const slot = pickNextTimer({ ...next, afterMs });

    if (slot === null) {
      return { key: null, dueAtMs: null, zone: null };
    }

    const result = await timers.at(tx.wired, {
      key: slot.key,
      topic: TASKS_TIMER_TOPIC,
      dueAtMs: slot.dueAtMs,
      payload: { jobID: next.jobID },
    });

    if (result.kind !== 'already-fired') {
      return { key: slot.key, dueAtMs: slot.dueAtMs, zone: next.followedZone };
    }

    afterMs = slot.dueAtMs;
  }
}
