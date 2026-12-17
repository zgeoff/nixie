import { resolveZone } from '../jobs/resolve-zone.ts';
import { parseTrigger } from './parse/parse-trigger.ts';
import { pickCheckedTrigger } from './pick-checked-trigger.ts';
import { pickDueFire } from './pick-due-fire.ts';
import type { SkipReason } from './pick-due-fire.ts';

export interface MissedRunsFacts {
  readonly jobID: string;

  // The trigger as the job was scheduled with it: at, or schedule.
  readonly given: unknown;

  // The time the job's slots count from.
  readonly afterMs: number;
  readonly nowMs: number;
  readonly ownerZone: string;
}

// unscheduled: the trigger is one a job can't be scheduled with. none: no slot fell due.
// catch-up: the job runs once, for the newest due slot. skip: the job runs none of them.
export type MissedRuns =
  | { readonly kind: 'unscheduled' }
  | { readonly kind: 'none' }
  | { readonly kind: 'catch-up'; readonly dueSlots: number }
  | { readonly kind: 'skip'; readonly dueSlots: number; readonly reason: SkipReason };

// The slots of a job that fell due between the time it counts from and now, and what its first fire
// does with them. Pure, and it fills the trigger as scheduling one does.
export function pickMissedRuns(facts: MissedRunsFacts): MissedRuns {
  const parsed = parseTrigger(facts.given);

  if (parsed.kind === 'invalid') {
    return { kind: 'unscheduled' };
  }

  const checked = pickCheckedTrigger(parsed.input, facts);

  if (checked.kind === 'refused') {
    return { kind: 'unscheduled' };
  }

  const due = pickDueFire({
    jobID: facts.jobID,
    trigger: checked.trigger,
    afterMs: facts.afterMs,
    zone: resolveZone(checked.trigger, facts.ownerZone),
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
