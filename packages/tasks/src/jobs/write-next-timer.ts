import type { WriteTx } from '@heynixie/core';
import { TIMER_TOPIC } from '../constants.ts';
import { pickNextFire } from '../schedule/pick-next-fire.ts';
import type { Trigger } from '../schedule/types.ts';
import type { ArmedTimer, Timers } from '../types.ts';

export interface NextTimer {
  readonly jobID: string;
  readonly trigger: Trigger;

  // The slot the timer arms for comes after this time.
  readonly afterMs: number;
  readonly zone: string;
}

// Arms the timer of the job's next slot, keyed by the slot, so a slot is armed once whatever
// retries. A one-shot has no slot after its own.
export function writeNextTimer(tx: WriteTx, timers: Timers, next: NextTimer): ArmedTimer {
  const fire = pickNextFire(next.jobID, next.trigger, next.afterMs, next.zone);

  if (fire === null || fire.scheduledFor <= next.afterMs) {
    return { key: null, dueAtMs: null };
  }

  const key = `${TIMER_TOPIC}/${fire.dedupeKey}`;

  timers.at(tx, {
    key,
    topic: TIMER_TOPIC,
    dueAtMs: fire.scheduledFor,
    payload: { jobID: next.jobID },
  });

  return { key, dueAtMs: fire.scheduledFor };
}
