import { buildLocalInstant } from '../zone/build-local-instant.ts';
import { buildZoneParts } from '../zone/build-zone-parts.ts';
import { addDays } from './add-days.ts';
import { getIntervalMs } from './get-interval-ms.ts';
import { isWithinHours } from './is-within-hours.ts';
import { pickNextFire, pickScheduleFire } from './pick-next-fire.ts';
import { toMinuteOfDay } from './to-minute-of-day.ts';
import { toNormalizedSchedule } from './to-normalized-schedule.ts';
import type { Hours, NextFire, NormalizedSchedule, Trigger } from './types.ts';

export interface DueFireFacts {
  readonly jobID: string;
  readonly trigger: Trigger;

  // the newest slot the job has fired or skipped, or the time it was scheduled
  readonly afterMs: number;

  // the IANA zone: the caller has resolved owner
  readonly zone: string;
  readonly nowMs: number;

  // the time of the owner's newest message, or null when there is none
  readonly lastMessageAtMs: number | null;
}

export type SkipReason = 'too-late' | 'catch-up-off' | 'window-closed';

export interface DueSlots {
  readonly slot: NextFire;

  // the newest of the earlier slots, oldest first, at most MAX_MISSED_SLOTS
  readonly missed: readonly number[];
  readonly missedCount: number;
}

// none: no slot is due. wait: the slot waits for a quiet conversation until retryAtMs. fire and
// skip carry the newest due slot; the earlier due slots collapse into it as missed.
export type DueFire =
  | { readonly kind: 'none' }
  | ({ readonly kind: 'wait'; readonly retryAtMs: number } & DueSlots)
  | ({ readonly kind: 'fire' } & DueSlots)
  | ({ readonly kind: 'skip'; readonly reason: SkipReason } & DueSlots);

// What a job does at one moment. Pure over the runtime's zone data.
export function pickDueFire(facts: DueFireFacts): DueFire {
  if ('at' in facts.trigger) {
    return pickOneShotFire(facts);
  }

  const schedule = toNormalizedSchedule(facts.trigger.schedule);
  const walk = walkDueSlots(facts, schedule);

  return walk === null ? { kind: 'none' } : pickDecision(facts, schedule, walk);
}

// A one-shot fires however late it is, and never skips.
function pickOneShotFire(facts: DueFireFacts): DueFire {
  const slot = pickNextFire(facts.jobID, facts.trigger, facts.afterMs, facts.zone);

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
    const slot = pickScheduleFire(facts.jobID, schedule, afterMs, facts.zone);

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

  if (schedule.hours !== null && schedule.idleMinutes !== null) {
    const untilMs = pickHoursEndMs(schedule.hours, walk.slot.scheduledFor, facts.zone);

    return pickQuietDecision(facts, { idleMinutes: schedule.idleMinutes, untilMs }, walk);
  }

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

  return lateMs <= getIntervalMs(schedule.repeat) / 2
    ? { kind: 'fire', ...walk }
    : { kind: 'skip', reason: 'too-late', ...walk };
}

// The end of the hours that hold the slot, as an instant. The hours include their end, and an until
// at or before from runs past midnight, so equal ends last a whole day.
function pickHoursEndMs(hours: Hours, slotMs: number, zone: string): number {
  const parts = buildZoneParts(slotMs, zone);
  const slotMinute = parts.hour * 60 + parts.minute;
  const fromMinute = toMinuteOfDay(hours.from);
  const untilMinute = toMinuteOfDay(hours.until);
  const isPastMidnight = untilMinute <= fromMinute && slotMinute >= fromMinute;
  const endDays = isPastMidnight ? 1 : 0;

  return buildLocalInstant(addDays(parts, endDays), untilMinute, zone);
}

interface QuietRule {
  readonly idleMinutes: number;
  readonly untilMs: number;
}

const MINUTE_MS = 60_000;

// A slot with idleMinutes fires once the conversation has been quiet that long, however late, and
// is skipped once its hours end. Until then it waits for the quiet time or the end of the hours.
function pickQuietDecision(facts: DueFireFacts, rule: QuietRule, walk: DueSlots): DueFire {
  if (facts.nowMs > rule.untilMs) {
    return { kind: 'skip', reason: 'window-closed', ...walk };
  }

  const lastMessageAtMs = facts.lastMessageAtMs;

  const quietAtMs =
    lastMessageAtMs === null ? facts.nowMs : lastMessageAtMs + rule.idleMinutes * MINUTE_MS;

  return quietAtMs <= facts.nowMs
    ? { kind: 'fire', ...walk }
    : { kind: 'wait', retryAtMs: Math.min(quietAtMs, rule.untilMs + 1), ...walk };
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
