import { buildZoneParts } from '../zone/build-zone-parts.ts';
import { getLateLimitMs } from './get-late-limit-ms.ts';
import { isWithinHours } from './is-within-hours.ts';
import { pickUnhandledFire } from './pick-unhandled-fire.ts';
import { toNormalizedSchedule } from './to-normalized-schedule.ts';
import type { NextFire, NormalizedSchedule, Schedule } from './types.ts';

interface DueFireFacts {
  readonly key: string;
  readonly schedule: Schedule;

  // the newest slot that has fired or been skipped, or the time the schedule was set
  readonly afterMs: number;

  // the key of the newest slot handled, which no change of zone brings back
  readonly handledKey?: string | null;

  // the IANA zone: the caller has resolved owner
  readonly zone: string;
  readonly nowMs: number;
}

// Why a time passed. outside-hours: its hours were over by the time it could come.
export type PassReason = 'too-late' | 'catch-up-off' | 'outside-hours';

interface DueSlots {
  readonly slot: NextFire;
  readonly missedCount: number;
}

// none: no slot is due. fire and skip carry the newest due slot; the earlier due slots collapse
// into it as missed.
type DueFire =
  | { readonly kind: 'none' }
  | ({ readonly kind: 'fire' } & DueSlots)
  | ({ readonly kind: 'skip'; readonly reason: PassReason } & DueSlots);

// What a schedule does at one moment. Pure over the runtime's zone data.
export function pickDueFire(facts: DueFireFacts): DueFire {
  const schedule = toNormalizedSchedule(facts.schedule);
  const walk = walkDueSlots(facts, schedule);

  return walk === null ? { kind: 'none' } : pickDecision(facts, schedule, walk);
}

function walkDueSlots(facts: DueFireFacts, schedule: NormalizedSchedule): DueSlots | null {
  let newest: NextFire | null = null;
  let afterMs = facts.afterMs;
  let missedCount = 0;

  for (;;) {
    const slot = pickUnhandledFire(
      facts.key,
      schedule,
      { afterMs, handledKey: facts.handledKey ?? null },
      facts.zone,
    );

    if (slot === null || slot.scheduledFor > facts.nowMs) {
      break;
    }

    if (newest !== null) {
      missedCount += 1;
    }

    newest = slot;
    afterMs = slot.scheduledFor;
  }

  return newest === null ? null : { slot: newest, missedCount };
}

function pickDecision(facts: DueFireFacts, schedule: NormalizedSchedule, walk: DueSlots): DueFire {
  const nowMs = facts.nowMs;

  // however slightly late, a fire that now lies outside the hours is skipped
  if (isOutsideHours(schedule, nowMs, facts.zone)) {
    return { kind: 'skip', reason: 'outside-hours', ...walk };
  }

  if (nowMs - walk.slot.scheduledFor <= getLateLimitMs(schedule)) {
    return { kind: 'fire', ...walk };
  }

  return {
    kind: 'skip',
    reason: schedule.catchUp === 'skip' ? 'catch-up-off' : 'too-late',
    ...walk,
  };
}

// The hours of a schedule in the repeat shape limit when it fires, so a late slot waits for no later
// hours: it is skipped.
function isOutsideHours(schedule: NormalizedSchedule, nowMs: number, zone: string): boolean {
  if (schedule.hours === null) {
    return false;
  }

  const parts = buildZoneParts(nowMs, zone);

  return !isWithinHours(schedule.hours, parts.hour * 60 + parts.minute);
}
