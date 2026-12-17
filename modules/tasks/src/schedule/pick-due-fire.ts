import { buildZoneParts } from '../zone/build-zone-parts.ts';
import { getIntervalMs } from './get-interval-ms.ts';
import { isWithinHours } from './is-within-hours.ts';
import { pickNextFire, pickScheduleFire } from './pick-next-fire.ts';
import { toNormalizedSchedule } from './to-normalized-schedule.ts';
import type { NextFire, NormalizedSchedule, Trigger } from './types.ts';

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

// none: no slot is due. wait: an idle window waits for a quiet conversation until retryAtMs. fire
// and skip carry the newest due slot; the earlier due slots collapse into it as missed.
export type DueFire =
  | { readonly kind: 'none' }
  | { readonly kind: 'wait'; readonly retryAtMs: number }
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
  const until = walk.slot.until;
  const idleMinutes = schedule.legacy?.idleMinutes ?? null;

  if (schedule.hours !== null && until !== null) {
    if (idleMinutes !== null) {
      return pickIdleWindowDecision(facts, idleMinutes, until, walk);
    }

    if (nowMs <= until) {
      return { kind: 'fire', ...walk };
    }
  }

  // however slightly late, a fire that now lies outside the hours is skipped
  if (schedule.legacy === null && isOutsideHours(schedule, nowMs, facts.zone)) {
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

const MINUTE_MS = 60_000;

// A window with idleMinutes fires once the conversation has been quiet that long, and is closed for
// good at the end of the window.
function pickIdleWindowDecision(
  facts: DueFireFacts,
  idleMinutes: number,
  untilMs: number,
  walk: DueSlots,
): DueFire {
  if (facts.nowMs > untilMs) {
    return { kind: 'skip', reason: 'window-closed', ...walk };
  }

  const lastMessageAtMs = facts.lastMessageAtMs;

  const quietAtMs =
    lastMessageAtMs === null ? facts.nowMs : lastMessageAtMs + idleMinutes * MINUTE_MS;

  return quietAtMs <= facts.nowMs
    ? { kind: 'fire', ...walk }
    : { kind: 'wait', retryAtMs: Math.min(quietAtMs, untilMs + 1) };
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
