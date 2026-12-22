import { buildZoneParts } from '../zone/build-zone-parts.ts';
import { getIntervalMs } from './get-interval-ms.ts';
import { isWithinHours } from './is-within-hours.ts';
import { pickNextFire } from './pick-next-fire.ts';
import { pickUnhandledFire } from './pick-unhandled-fire.ts';
import { toNormalizedSchedule } from './to-normalized-schedule.ts';
import type { NextFire, NormalizedSchedule, Timing } from './types.ts';

export interface DueFireFacts {
  readonly key: string;
  readonly timing: Timing;

  // the newest slot that has fired or been skipped, or the time the timing was set
  readonly afterMs: number;

  // the key of the newest slot handled, which no change of zone brings back
  readonly handledKey?: string | null;

  // set for a schedule that catches up however late, in place of within half its interval
  readonly catchesUpAnyTime?: true;

  // the IANA zone: the caller has resolved owner
  readonly zone: string;
  readonly nowMs: number;
}

export type SkipReason = 'too-late' | 'catch-up-off';

export interface DueSlots {
  readonly slot: NextFire;

  // the newest of the earlier slots, oldest first, at most MAX_MISSED_SLOTS
  readonly missed: readonly number[];
  readonly missedCount: number;
}

// none: no slot is due. fire and skip carry the newest due slot; the earlier due slots collapse
// into it as missed.
export type DueFire =
  | { readonly kind: 'none' }
  | ({ readonly kind: 'fire' } & DueSlots)
  | ({ readonly kind: 'skip'; readonly reason: SkipReason } & DueSlots);

// What a timing does at one moment. Pure over the runtime's zone data.
export function pickDueFire(facts: DueFireFacts): DueFire {
  if ('at' in facts.timing) {
    return pickOneShotFire(facts);
  }

  const schedule = toNormalizedSchedule(facts.timing.schedule);
  const walk = walkDueSlots(facts, schedule);

  return walk === null ? { kind: 'none' } : pickDecision(facts, schedule, walk);
}

// A one-shot fires however late it is, and never skips.
function pickOneShotFire(facts: DueFireFacts): DueFire {
  const slot = pickNextFire(facts.key, facts.timing, facts.afterMs, facts.zone);

  if (slot === null || slot.scheduledFor > facts.nowMs) {
    return { kind: 'none' };
  }

  return { kind: 'fire', slot, missed: [], missedCount: 0 };
}

const MAX_MISSED_SLOTS = 20;

// Walks the due slots after the watermark, and keeps only the newest few in memory.
function walkDueSlots(facts: DueFireFacts, schedule: NormalizedSchedule): DueSlots | null {
  let newest: NextFire | null = null;
  let afterMs = facts.afterMs;
  let missedCount = 0;
  const missed: number[] = [];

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
      missed.push(newest.scheduledFor);

      missedCount += 1;

      if (missed.length > MAX_MISSED_SLOTS) {
        missed.shift();
      }
    }

    newest = slot;
    afterMs = slot.scheduledFor;
  }

  return newest === null ? null : { slot: newest, missed, missedCount };
}

// A fire that runs later than this after its slot is a catch-up.
const CATCH_UP_THRESHOLD_MS = 60_000;

function pickDecision(facts: DueFireFacts, schedule: NormalizedSchedule, walk: DueSlots): DueFire {
  const nowMs = facts.nowMs;

  // however slightly late, a fire that now lies outside the hours is skipped
  if (isOutsideHours(schedule, nowMs, facts.zone)) {
    return { kind: 'skip', reason: 'too-late', ...walk };
  }

  const lateMs = nowMs - walk.slot.scheduledFor;

  if (lateMs <= CATCH_UP_THRESHOLD_MS) {
    return { kind: 'fire', ...walk };
  }

  if (schedule.catchUp === 'skip') {
    return { kind: 'skip', reason: 'catch-up-off', ...walk };
  }

  return facts.catchesUpAnyTime === true || lateMs <= getIntervalMs(schedule.repeat) / 2
    ? { kind: 'fire', ...walk }
    : { kind: 'skip', reason: 'too-late', ...walk };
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
