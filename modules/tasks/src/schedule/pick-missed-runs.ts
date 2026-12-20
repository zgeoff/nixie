import { resolveZone } from '../jobs/resolve-zone.ts';
import { parseJobTiming } from './parse-job-timing.ts';
import { pickCheckedTiming } from './pick-checked-timing.ts';
import { pickJobDueFire } from './pick-job-due-fire.ts';
import type { JobSkipReason } from './pick-job-due-fire.ts';

export interface MissedRunsFacts {
  readonly jobID: string;

  // The timing as the job was scheduled with it: at, or schedule.
  readonly given: unknown;

  // The time the job's slots count from.
  readonly afterMs: number;
  readonly nowMs: number;
  readonly ownerZone: string;
}

// unscheduled: the timing is one a job can't be scheduled with. none: no slot fell due.
// catch-up: the job runs once, for the newest due slot. skip: the job runs none of them.
export type MissedRuns =
  | { readonly kind: 'unscheduled' }
  | { readonly kind: 'none' }
  | { readonly kind: 'catch-up'; readonly dueSlots: number }
  | { readonly kind: 'skip'; readonly dueSlots: number; readonly reason: JobSkipReason };

// The slots of a job that fell due between the time it counts from and now, and what its first fire
// does with them. Pure, and it fills the timing as scheduling one does.
export function pickMissedRuns(facts: MissedRunsFacts): MissedRuns {
  const parsed = parseJobTiming(facts.given);

  if (parsed.kind === 'invalid') {
    return { kind: 'unscheduled' };
  }

  const checked = pickCheckedTiming(parsed.input, facts);

  if (checked.kind === 'refused') {
    return { kind: 'unscheduled' };
  }

  const due = pickJobDueFire({
    jobID: facts.jobID,
    timing: checked.timing,
    afterMs: facts.afterMs,
    zone: resolveZone(checked.timing, facts.ownerZone),
    nowMs: facts.nowMs,
    lastMessageAtMs: null,
  });

  if (due.kind === 'none' || due.kind === 'wait') {
    return { kind: 'none' };
  }

  const dueSlots = due.missedCount + 1;

  return due.kind === 'fire'
    ? { kind: 'catch-up', dueSlots }
    : { kind: 'skip', dueSlots, reason: due.reason };
}
