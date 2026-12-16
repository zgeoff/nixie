import type { WriteTx } from '@heynixie/core';
import { TIMER_TOPIC } from '../constants.ts';
import type { ArmedTimer, Timers } from '../types.ts';
import { pickNextTimer } from './pick-next-timer.ts';
import type { NextTimer } from './pick-next-timer.ts';

// Arms the timer of the job's next slot, as the slot's pick names it.
export function writeNextTimer(tx: WriteTx, timers: Timers, next: NextTimer): ArmedTimer {
  const slot = pickNextTimer(next);

  if (slot === null) {
    return { key: null, dueAtMs: null };
  }

  timers.at(tx, {
    key: slot.key,
    topic: TIMER_TOPIC,
    dueAtMs: slot.dueAtMs,
    payload: { jobID: next.jobID },
  });

  return { key: slot.key, dueAtMs: slot.dueAtMs };
}
