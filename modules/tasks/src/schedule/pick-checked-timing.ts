import { checkSchedule } from '@heynixie/timers';
import { MIN_GAP_MINUTES } from '../constants.ts';
import type { JobTiming } from '../types.ts';

type TimingRefusal =
  | { readonly kind: 'in-the-past'; readonly nowMs: number }
  | {
      readonly kind: 'refused';
      readonly code: string;
      readonly path: string;
      readonly sentence: string;
    };

export type CheckedTiming =
  | { readonly kind: 'ok'; readonly timing: JobTiming }
  | { readonly kind: 'refused'; readonly refusal: TimingRefusal };

export interface TimingFacts {
  // The time the job's slots count from: now, or an earlier time an import carries over.
  readonly afterMs: number;
  readonly nowMs: number;
  readonly ownerZone: string;
}

// A one-shot lies after the time its job counts from. A schedule passes the repeat check, which
// fills its start date from that time, so the slots after it stay in the schedule. Quiet minutes
// wait within hours, so a schedule with them needs hours.
export function pickCheckedTiming(timing: JobTiming, facts: TimingFacts): CheckedTiming {
  if ('at' in timing) {
    return Date.parse(timing.at) > facts.afterMs
      ? { kind: 'ok', timing }
      : { kind: 'refused', refusal: { kind: 'in-the-past', nowMs: facts.nowMs } };
  }

  const { idleMinutes, ...schedule } = timing.schedule;

  if (idleMinutes !== undefined && schedule.hours === undefined) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'refused',
        code: 'IDLE_NEEDS_HOURS',
        path: 'idleMinutes',
        sentence:
          'idleMinutes waits within hours, and skips the run once they end: add hours, such as { "from": "09:00", "until": "17:00" }, or drop idleMinutes.',
      },
    };
  }

  const checked = checkSchedule(schedule, {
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

  const idle = idleMinutes === undefined ? {} : { idleMinutes };

  return { kind: 'ok', timing: { schedule: { ...checked.schedule, ...idle } } };
}
