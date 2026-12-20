import { pickDueFire, pickNextFire } from '@heynixie/timers';
import type { DueSlots, Schedule, SkipReason } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import type { JobTiming } from '../types.ts';

export interface JobDueFacts {
  readonly jobID: string;
  readonly timing: JobTiming;

  // the newest slot the job has fired or skipped, or the time it was scheduled
  readonly afterMs: number;

  // the IANA zone: the caller has resolved owner
  readonly zone: string;
  readonly nowMs: number;

  // the time of the owner's newest message, or null when there is none
  readonly lastMessageAtMs: number | null;
}

// Why a schedule passed over its newest due slot: the timers reasons, or a quiet-time slot whose
// hours ended before the conversation went quiet.
export type JobSkipReason = SkipReason | 'window-closed';

// none: no slot is due. wait: the slot waits for a quiet conversation until retryAtMs. fire and
// skip carry the newest due slot; the earlier due slots collapse into it as missed.
export type JobDueFire =
  | { readonly kind: 'none' }
  | ({ readonly kind: 'wait'; readonly retryAtMs: number } & DueSlots)
  | ({ readonly kind: 'fire' } & DueSlots)
  | ({ readonly kind: 'skip'; readonly reason: JobSkipReason } & DueSlots);

// What a job does at one moment. Pure over the runtime's zone data. The timers schedule walks the
// due slots, and a schedule with hours and idleMinutes then decides by the quiet time in place of
// the catch-up rules.
export function pickJobDueFire(facts: JobDueFacts): JobDueFire {
  const due = pickDueFire({
    key: facts.jobID,
    timing: facts.timing,
    afterMs: facts.afterMs,
    zone: facts.zone,
    nowMs: facts.nowMs,
  });

  if (due.kind === 'none' || !('schedule' in facts.timing)) {
    return due;
  }

  const hours = facts.timing.schedule.hours;
  const idleMinutes = facts.timing.schedule.idleMinutes;

  if (hours === undefined || idleMinutes === undefined) {
    return due;
  }

  const slots = { slot: due.slot, missed: due.missed, missedCount: due.missedCount };
  const untilMs = pickHoursEndMs(hours, slots.slot.scheduledFor, facts.zone);

  return pickQuietDecision(facts, { idleMinutes, untilMs }, slots);
}

type Hours = NonNullable<Schedule['hours']>;

// The end of the hours that hold the slot, as an instant: the first local time of their end at or
// after the slot. The hours include their end, and an until at or before from runs past midnight,
// so equal ends last a whole day and count from just after the slot.
function pickHoursEndMs(hours: Hours, slotMs: number, zone: string): number {
  const afterMs = hours.from === hours.until ? slotMs : slotMs - 1;

  const end = pickNextFire(
    'hours-end',
    { schedule: { repeat: { frequency: 'daily', at: [hours.until] }, zone, catchUp: 'once' } },
    afterMs,
    zone,
  );

  invariant(end !== null, 'a daily time always comes again');

  return end.scheduledFor;
}

interface QuietRule {
  readonly idleMinutes: number;
  readonly untilMs: number;
}

const MINUTE_MS = 60_000;

// A slot with idleMinutes fires once the conversation has been quiet that long, however late, and
// is skipped once its hours end. Until then it waits for the quiet time or the end of the hours.
function pickQuietDecision(facts: JobDueFacts, rule: QuietRule, slots: DueSlots): JobDueFire {
  if (facts.nowMs > rule.untilMs) {
    return { kind: 'skip', reason: 'window-closed', ...slots };
  }

  const lastMessageAtMs = facts.lastMessageAtMs;

  const quietAtMs =
    lastMessageAtMs === null ? facts.nowMs : lastMessageAtMs + rule.idleMinutes * MINUTE_MS;

  return quietAtMs <= facts.nowMs
    ? { kind: 'fire', ...slots }
    : { kind: 'wait', retryAtMs: Math.min(quietAtMs, rule.untilMs + 1), ...slots };
}
