import { TASKS_TIMER_TOPIC } from '../constants.ts';
import { pickNextFire } from '../schedule/pick-next-fire.ts';
import type { Trigger } from '../schedule/types.ts';

export interface NextTimer {
  readonly jobID: string;
  readonly trigger: Trigger;

  // The slot the timer arms for comes after this time.
  readonly afterMs: number;
  readonly zone: string;
}

export interface ArmedSlot {
  readonly key: string;
  readonly dueAtMs: number;
}

// The timer of the job's next slot, keyed by the slot, so a slot is armed once whatever retries. A
// one-shot has no slot after its own.
export function pickNextTimer(next: NextTimer): ArmedSlot | null {
  const fire = pickNextFire(next.jobID, next.trigger, next.afterMs, next.zone);

  if (fire === null || fire.scheduledFor <= next.afterMs) {
    return null;
  }

  return { key: `${TASKS_TIMER_TOPIC}/${fire.dedupeKey}`, dueAtMs: fire.scheduledFor };
}
