import { checkSchedule } from '@heynixie/scheduling';
import type { Trigger } from '@heynixie/scheduling';
import { MIN_GAP_MINUTES } from '../constants.ts';

type TriggerRefusal =
  | { readonly kind: 'in-the-past'; readonly nowMs: number }
  | {
      readonly kind: 'refused';
      readonly code: string;
      readonly path: string;
      readonly sentence: string;
    };

export type CheckedTrigger =
  | { readonly kind: 'ok'; readonly trigger: Trigger }
  | { readonly kind: 'refused'; readonly refusal: TriggerRefusal };

export interface TriggerFacts {
  // The time the job's slots count from: now, or an earlier time an import carries over.
  readonly afterMs: number;
  readonly nowMs: number;
  readonly ownerZone: string;
}

// A one-shot lies after the time its job counts from. A schedule passes the repeat check, which
// fills its start date from that time, so the slots after it stay in the schedule.
export function pickCheckedTrigger(trigger: Trigger, facts: TriggerFacts): CheckedTrigger {
  if ('at' in trigger) {
    return Date.parse(trigger.at) > facts.afterMs
      ? { kind: 'ok', trigger }
      : { kind: 'refused', refusal: { kind: 'in-the-past', nowMs: facts.nowMs } };
  }

  if (!('repeat' in trigger.schedule)) {
    return { kind: 'ok', trigger };
  }

  const checked = checkSchedule(trigger.schedule, {
    nowMs: facts.afterMs,
    ownerZone: facts.ownerZone,
    minGapMinutes: MIN_GAP_MINUTES,
  });

  if (checked.status === 'refused') {
    return {
      kind: 'refused',
      refusal: {
        kind: 'refused',
        code: checked.code,
        path: checked.path,
        sentence: checked.sentence,
      },
    };
  }

  return { kind: 'ok', trigger: { schedule: checked.schedule } };
}
